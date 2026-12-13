import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { CadElement, CadTool, IslandElement, TextElement, ThreeCenterCurveElement } from './types';
import { 
  calculateWidening, 
  generateChannelizingIsland, 
  sampleCubicBezier, 
  getLineBezierRepresentation, 
  getPathOffsetCurves, 
  generateHatchingLines,
  distance,
  lerp,
  normalize,
  sampleClosedBezierLoop,
  generateCrosswalkStripes,
  getBezierMinRadiusOfCurvature,
  generateParkingZoneSlots
} from './geometry';
import { simStore, useSimStore } from './simulation/store';
import { buildObstacles } from './simulation/obstacles';
import { loadSimulation, serializeSimulation } from './simulation/persist';
import { emptyDoc, newId } from './simulation/model';
import { cadMinPathRadius, CAD_VEHICLE_MAP, CadDesignVehicle } from './simulation/vehicles';
import SimPanel from './simulation/ui/SimPanel';
import { getSimulationPrimitives, simulationLegend, exportableEntries } from './simulation/exportPrims';
import SimHud from './simulation/ui/SimHud';
import SimTour, { simTourSeen } from './simulation/ui/SimTour';
import { SIM_TOOLS, SIM_SELECT_DEF } from './simulation/ui/SimToolPalette';
import { renderToolIcon } from './components/Toolbar';
import PropsPanel from './components/PropsPanel';
import { transformSelection } from './transform';
import { flipMarkings, updateSelection } from './selection';
import { QuickSelect } from './ui/QuickSelect';
import { TransformDialog } from './ui/TransformDialog';
import CadCanvas, { getElementBoundingBox } from './components/CadCanvas';
import { exportElementsToDXF } from './dxf';
import { renderElementsToPng } from './exportPng';
import { computeQuantities, layerKeyOf, MARKING_NAMES } from './markings';
import { readPresets, type IntersectionPreset } from './intersectionPresets';
import { projectError } from './projectCheck';
import { StreetDesigner } from './ui/StreetDesigner';
import { readStreetBrief } from './street';
import { ClearanceAudit } from './ui/ClearanceAudit';
import { auditInput, type AuditInput } from './clearanceAudit';
import { JunctionSpace } from './ui/JunctionSpace';
import type { SpaceSettings, SpaceInput } from './junctionSpace';
import { targetDiameter } from './waiting';
import { wholeJunctionPlan,blockFrame,dutchPlan,dutchCases } from './dutch';
import { wholeJunctionPaths,junctionExample,refugeExample, streetExample } from './designExample';
import { selectedSources } from './refugeDesign';
import { StartDrawing } from './ui/StartDrawing';
import { DutchDesigner } from './ui/DutchDesigner';
import { Bike, Footprints, ScanLine } from 'lucide-react';
import { CornerDesigner, newCorner, type CornerDraft } from './ui/CornerDesigner';
import { placementFromPoints } from './threeCenter';
import { RefugeDesigner, type RefugeDraft } from './ui/RefugeDesigner';
import { IntersectionDesigner } from './ui/IntersectionDesigner';
import { saveAutosave, loadAutosave, clearAutosave, type AutosaveRecord, type SaveResult } from './autosave';
import { TOOL_CATEGORIES, ALL_TOOLS } from './ui/toolCatalog';
import { MenuBar, MenuDef, MenuItem, RibbonTabs, Ribbon, RibbonGroup, RibbonBigButton, RibbonButton, RibbonCheck, RibbonField, fieldStyle, StatusBar, StatusToggle } from './ui/Drafting';
import { LayerPanel, ExportLayerPicker, QuantityPanel, ArrowTypeBar, ConfirmDialog, AutosaveBanner, Toggle } from './ui/Panels';
import logoUrl from './assets/logo.svg';
import { PaletteName } from './renderPrimitives';
import { SheetSize, SheetOrientation, STANDARD_SCALES } from './sheet';
import { CornerDownRight, Shield, Waypoints, Info, ListFilter, PanelRight, CheckCircle2, AlertTriangle, Move, RotateCcw, RotateCw, Image as ImageIcon, Upload, Trash2, Ruler, X, MousePointer2, Copy, ClipboardPaste, CopyPlus, Maximize, FileCode2, Table, Download, ChevronUp, ChevronDown } from 'lucide-react';

/** 匯出設定（含圖框資料），存在瀏覽器以便下次沿用 */
interface ExportOptions {
  palette: PaletteName;
  includeConstruction: boolean;
  includeAnnotations: boolean;
  /** 標準圖紙（圖框＋標題欄） */
  titleBlock: boolean;
  includeSimulation: boolean;
  /** 不匯出的圖層（與畫面顯示分開） */
  excludedLayers: string[];
  sheetSize: SheetSize;
  orientation: SheetOrientation;
  /** 0 = 自動 */
  scale: number;
  northDeg: number;
  rotateToNorth: boolean;
  drawingNo: string;
  designer: string;
  drafter: string;
  checker: string;
}
const EXPORT_OPTIONS_KEY = 'webtrafficcad.exportOptions';
const DEFAULT_EXPORT_OPTIONS: ExportOptions = {
  palette: 'print', includeConstruction: false, includeAnnotations: true, titleBlock: true, includeSimulation: true,
  excludedLayers: [], sheetSize: 'A3', orientation: 'landscape', scale: 0, northDeg: 0, rotateToNorth: false,
  drawingNo: '', designer: '', drafter: '', checker: '',
};
function loadExportOptions(): ExportOptions {
  try {
    const raw = localStorage.getItem(EXPORT_OPTIONS_KEY);
    if (raw) return { ...DEFAULT_EXPORT_OPTIONS, ...JSON.parse(raw) };
  } catch { /* 忽略 */ }
  return DEFAULT_EXPORT_OPTIONS;
}

export default function App() {
  // App Mode State: 'cad' | 'simulation' (預設為 'cad')
  const [appMode, setAppMode] = useState<'cad' | 'simulation'>('cad');

  // 軌跡模擬狀態集中在 simStore（src/simulation/store.ts）
  const sim = useSimStore();
  const [showSimTour, setShowSimTour] = useState<boolean>(false);
  const [simDocVersion, setSimDocVersion] = useState<number>(0);

  // Central elements state (Geometries Array)
  const [elements, setElements] = useState<CadElement[]>([]);
  const [activeTool, setActiveTool] = useState<CadTool>('select');
  const [selectedElement, setSelectedElement] = useState<CadElement | null>(null);
  const [selectedElementIds, setSelectedElementIds] = useState<string[]>([]);
  const [selectedAnchorIndices, setSelectedAnchorIndices] = useState<number[]>([]);

  // Parking stamp & zone state configurations for default parameters
  const [parkingStampConfig, setParkingStampConfig] = useState({
    slotType: 'car' as 'car' | 'motorcycle',
    width: 2.5,
    length: 5.5,
    angle: 0 // in radians
  });

  const [parkingZoneConfig, setParkingZoneConfig] = useState({
    slotType: 'car' as 'car' | 'motorcycle',
    width: 2.5,
    length: 5.5,
    angle: 90, // in degrees relative to tangent
    gap: 0.2,  // in meters
    side: 'right' as 'left' | 'right'
  });

  const [roadArrowConfig, setRoadArrowConfig] = useState({
    arrowType: 'straight' as 'straight' | 'left' | 'right' | 'straight_left' | 'straight_right',
    length: 5.0,
    angle: 0 // in radians
  });

  // Undo / Redo system historical timeline
  const [brief,setBrief]=useState(()=>readStreetBrief());
  type CadSnapshot={elements:CadElement[];space?:SpaceSettings};

  const [historyStack, setHistoryStack] = useState<CadSnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<CadSnapshot[]>([]);

  // Custom persistent toast state for graceful sandboxed alerts
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' | 'info' } | null>(null);

  const showToast = (message: string, type: 'success' | 'error' | 'info' = 'info') => {
    setToast({ message, type });
  };

  useEffect(() => {
    if (toast) {
      const timer = setTimeout(() => {
        setToast(null);
      }, 4000);
      return () => clearTimeout(timer);
    }
  }, [toast]);

  // Clear selected handle indices when selected element changes
  useEffect(() => {
    setSelectedAnchorIndices([]);
  }, [selectedElement?.id]);

  // Global Engineering settings
  const [R2, setR2] = useState<number>(10.0); // Default 10 meters radius
  const [designVehicle, setDesignVehicle] = useState<'passenger' | 'semi_trailer' | 'articulated'>('semi_trailer');
  const [bgImage, setBgImage] = useState<any>(null);
  const [exportedImage, setExportedImage] = useState<string | null>(null);
  const [projectName, setProjectName] = useState<string>('未命名路口配置');
  const [exportOptions, setExportOptions] = useState<ExportOptions>(loadExportOptions);
  useEffect(() => {
    try { localStorage.setItem(EXPORT_OPTIONS_KEY, JSON.stringify(exportOptions)); } catch { /* 無痕模式等 */ }
  }, [exportOptions]);
  const setExportOpt = <K extends keyof ExportOptions>(key: K, value: ExportOptions[K]) => setExportOptions(prev => ({ ...prev, [key]: value }));
  const [fitRequest, setFitRequest] = useState<number>(0);
  const [ribbonTab, setRibbonTab] = useState<'draw' | 'view' | 'output'>('draw');
  const [drawer, setDrawer] = useState(false);
  const [panelHidden, setPanelHidden] = useState(false);
  const [ribbonHidden, setRibbonHidden] = useState(() => window.innerHeight < 480);
  const [narrow, setNarrow] = useState(() => window.matchMedia('(max-width: 899px)').matches);
  useEffect(() => {
    const media = window.matchMedia('(max-width: 899px)');
    const onChange = () => { setNarrow(media.matches); setDrawer(false); };
    const short = window.matchMedia('(max-height: 479px)');
    const onHeight = () => setRibbonHidden(short.matches);
    media.addEventListener('change', onChange);
    short.addEventListener('change', onHeight);
    return () => {
      media.removeEventListener('change', onChange);
      short.removeEventListener('change', onHeight);
    };
  }, []);
  const panelOpen = narrow ? drawer : !panelHidden;
  const togglePanel = () => narrow ? setDrawer(v => !v) : setPanelHidden(v => !v);
  const switchTab = (tab: 'draw' | 'view' | 'output') => {
    setRibbonTab(tab);
    setRibbonHidden(false);
    setDrawer(false);
  };
  const [bottomTab, setBottomTab] = useState<'layers' | 'qty'>('layers');
  const [showHelp, setShowHelp] = useState<boolean>(false);
  const [layersCollapsed, setLayersCollapsed] = useState<boolean>(false);
  const [hiddenLayers, setHiddenLayers] = useState<string[]>([]);
  const [snapToIntersection, setSnapToIntersection] = useState<boolean>(true);
  const [confirmDialog, setConfirmDialog] = useState<{ title: string; message: string; confirmLabel: string; onConfirm: () => void } | null>(null);
  const [autosaveOffer, setAutosaveOffer] = useState<AutosaveRecord | null>(null);
  const [isDirty, setIsDirty] = useState<boolean>(false);
  const [saveState, setSaveState] = useState<SaveResult | 'idle' | 'pending'>('idle');
  const [autosaveReady, setAutosaveReady] = useState(false);
  // 載入專案後的第一次內容變更不算「未存檔」
  const skipDirtyRef = useRef<boolean>(false);
  const projectFileBase = () => `${(projectName || 'WebTrafficCAD').replace(/[\\/:*?"<>|]/g, '_')}_${new Date().toISOString().slice(0, 10)}`;
  const fileInputRef = useRef<HTMLInputElement>(null);




  // Snapping options
  const [snapToGrid, setSnapToGrid] = useState<boolean>(false);
  const [snapToEndpoint, setSnapToEndpoint] = useState<boolean>(true);
  const [snapToMidpoint, setSnapToMidpoint] = useState<boolean>(true);
  const [snapToNearest, setSnapToNearest] = useState<boolean>(true);

  // Background Grid options
  const [showGrid, setShowGrid] = useState<boolean>(true);
  const [minorGridInterval, setMinorGridInterval] = useState<number>(1);
  const [majorGridInterval, setMajorGridInterval] = useState<number>(5);

  // Register Global Hotkeys (Ctrl+Z, Ctrl+Y, V to select, and Delete/Backspace to delete selected elements)
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        return;
      }
      const isCmdOrCtrl = e.ctrlKey || e.metaKey;

      if (appMode === 'simulation') {
        if (e.target instanceof HTMLSelectElement) return;
        handleSimKey(e);
        return;
      }

      if (isCmdOrCtrl && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        handleUndo();
      } else if (isCmdOrCtrl && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      } else if (!isCmdOrCtrl && !e.altKey && e.key.toLowerCase() === 'v') {
        e.preventDefault();
        setActiveTool('select');
      } else if (activeTool === 'select' && (selectedElement || selectedElementIds.length > 0) && (e.key === 'Delete' || e.key === 'Backspace')) {
        e.preventDefault();
        const idsToDel = selectedElementIds.length > 0 ? selectedElementIds : (selectedElement ? [selectedElement.id] : []);
        if (idsToDel.length > 0) {
          saveHistory(elements);
          const removed = new Set(idsToDel);
          setElements(prev => prev.filter(el => !removed.has(el.id)));
          setSelectedElement(null);
          setSelectedElementIds([]);
        }
      }
    };
    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [
    elements, historyStack, redoStack, brief.space, activeTool, selectedElement, selectedElementIds,
    appMode,
  ]);

  // ---------- 軌跡模擬：快捷鍵、障礙物同步、提示與確認 ----------
  /** 模擬模式快捷鍵（與 CAD 一致：V 選取、Enter 完成、Esc 取消、Ctrl+Z／Y 復原重做） */
  const spaceTapRef = useRef<{ t: number; used: boolean } | null>(null);
  const handleSimKey = (e: KeyboardEvent) => {
    const st = simStore;
    const k = e.key;
    const ctrl = e.ctrlKey || e.metaKey;
    if (ctrl && k.toLowerCase() === 'z' && !e.shiftKey) { e.preventDefault(); st.undo(); return; }
    if (ctrl && (k.toLowerCase() === 'y' || (k.toLowerCase() === 'z' && e.shiftKey))) { e.preventDefault(); st.redo(); return; }
    if (ctrl) return;
    if (k === 'Enter') { e.preventDefault(); if (st.draft) st.finishDraft(); return; }
    if (k === 'Escape') {
      e.preventDefault();
      const d = st.draft;
      const hasContent = d && !(d.source.kind === 'intersection' && !d.source.params.p0);
      if (hasContent) st.cancelDraft();
      else if (st.ui.tool !== 'select') st.setTool('select');
      else st.selectPath(null);
      return;
    }
    if (k === 'Backspace') {
      e.preventDefault();
      if (st.draft) st.removeLastDraftNode();
      else st.deleteSelectedNode();
      return;
    }
    if (k === 'Delete') {
      e.preventDefault();
      if (st.draft) st.removeLastDraftNode();
      else if (!st.deleteSelectedNode() && st.ui.activePathId) st.deletePath(st.ui.activePathId);
      return;
    }
    if (e.code === 'Space') {
      if (!e.repeat) spaceTapRef.current = { t: performance.now(), used: false };
      return;
    }
    const map: Record<string, 'select' | 'polyline' | 'intersection' | 'pen' | 'freehand'> = { v: 'select', p: 'polyline', i: 'intersection', n: 'pen', b: 'freehand' };
    const tool = map[k.toLowerCase()];
    if (tool) { e.preventDefault(); st.setTool(tool); }
  };

  // 單按 Space（沒有拖曳平移）＝播放／暫停
  useEffect(() => {
    if (appMode !== 'simulation') return;
    const onUp = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || !spaceTapRef.current) return;
      const tap = spaceTapRef.current;
      spaceTapRef.current = null;
      if (!tap.used && performance.now() - tap.t < 300 && !(e.target instanceof HTMLInputElement)) simStore.togglePlay();
    };
    const onDown = () => { if (spaceTapRef.current) spaceTapRef.current.used = true; };
    window.addEventListener('keyup', onUp);
    window.addEventListener('pointerdown', onDown, true);
    return () => { window.removeEventListener('keyup', onUp); window.removeEventListener('pointerdown', onDown, true); };
  }, [appMode]);

  // 提示、確認對話框與文件變更通知
  useEffect(() => {
    simStore.onToast = (m, t) => showToast(m, t ?? 'info');
    simStore.onConfirm = (title, message, confirmLabel, run) => setConfirmDialog({ title, message, confirmLabel, onConfirm: run });
    simStore.onDocChange = () => setSimDocVersion(v => v + 1);
  });


  function snapshot(currentElements:CadElement[]):CadSnapshot {
    // 只保存繪圖與連動的差集設定。道路調查筆記、等候條件和模擬另行管理。
    return {elements:structuredClone(currentElements),space:brief.space};
  }
  const saveHistory = (currentElements: CadElement[]) => {
    const step=snapshot(currentElements);
    setHistoryStack(prev=>{
      const last=prev.at(-1);
      return last && last.space===step.space && JSON.stringify(last.elements)===JSON.stringify(step.elements)?prev:[...prev,step];
    });
    setRedoStack([]);
  };
  const restoreStep=(step:CadSnapshot)=>{
    setElements(step.elements);
    setBrief(prev=>({...prev,space:step.space}));
    setSelectedElement(null);
    setSelectedElementIds([]);
    setSelectedAnchorIndices([]);
  };
  const handleUndo = () => {
    const previous=historyStack.at(-1);
    if (!previous) return;
    const current=snapshot(elements);
    setHistoryStack(prev => prev.slice(0, -1));
    setRedoStack(prev => [...prev,current]);
    restoreStep(previous);
  };
  const handleRedo = () => {
    const next=redoStack.at(-1);
    if (!next) return;
    const current=snapshot(elements);
    setRedoStack(prev => prev.slice(0, -1));
    setHistoryStack(prev => [...prev,current]);
    restoreStep(next);
  };

  // Handlers
  const handleAddElement = (el: CadElement) => {
    saveHistory(elements);
    setElements(prev => [...prev, el]);
  };

  const handleUpdateElement = (updated: CadElement) => {
    // Only update elements state
    setElements(prev => prev.map(el => el.id === updated.id ? updated : el));
    // Synced properties updates
    if (selectedElement && selectedElement.id === updated.id) {
      setSelectedElement(updated);
    }
  };

  const handlePropsUpdateElement = (updated: CadElement) => {
    const ids = new Set<string>(selectedElementIds);
    setElements(prev => selectedElement?.id === updated.id && ids.has(updated.id)
      ? updateSelection(prev, ids, selectedElement, updated)
      : prev.map(el => el.id === updated.id ? updated : el));

    if (selectedElement && selectedElement.id === updated.id) {
      setSelectedElement(updated);
    }
  };

  // 畫布只收到「可見」物件，因此以 id 合併，避免隱藏圖層的物件被覆蓋掉
  const handleUpdateElements = (nextElements: CadElement[]) => {
    const byId = new Map(nextElements.map(el => [el.id, el]));
    setElements(prev => prev.map(el => byId.get(el.id) ?? el));
    if (selectedElement) {
      const updatedSel = nextElements.find(el => el.id === selectedElement.id);
      if (updatedSel) {
        setSelectedElement(updatedSel);
      }
    }
  };

  const handleDeleteElement = (id: string) => {
    saveHistory(elements);
    setElements(prev => prev.filter(el => el.id !== id));
    if (selectedElement?.id === id) {
      setSelectedElement(null);
    }
    setSelectedElementIds(prev => prev.filter(x => x !== id));
  };

  // 清空畫布：先以內建對話框確認（不使用瀏覽器 confirm，沙盒環境也能用），且可復原
  const handleClearCanvas = () => {
    setConfirmDialog({
      title: '清空畫布',
      message: `將刪除畫布上全部 ${elements.length} 個物件。清空後仍可按「復原（Ctrl+Z）」找回。`,
      confirmLabel: '清空',
      onConfirm: () => {
        saveHistory(elements);
        setElements([]);
        setSelectedElement(null);
        setSelectedElementIds([]);
      },
    });
  };

  // Save history before discrete active handles drag begins
  const handleSaveHistoryBeforeDrag = () => {
    saveHistory(elements);
  };

  const [presets, setPresets] = useState<IntersectionPreset[]>([]);
  const [startHidden, setStartHidden] = useState(false);
  const [designing, setDesigning] = useState(false);
  const [street,setStreet]=useState(false);
  const [audit,setAudit]=useState<AuditInput|null>(null);
  const [dutch, setDutch] = useState(false);
  const applyIntersection = (plan: CadElement[], append: boolean) => {
    setStartHidden(true);
    if (append) {
      addAndSelect(plan);
    } else {
      saveHistory(elements);
      setElements(plan);
      setSelectedElement(null);
      setSelectedElementIds([]);
      setActiveTool('select');
    }
    setSelectedAnchorIndices([]);
    setFitRequest(n => n + 1);
    setDesigning(false);
    showToast('已建立十字路口，可逐項編輯標線。', 'success');
  };

  const handleGenerateIslandFromCurve = (curve: ThreeCenterCurveElement) => {
    const laneWidth = calculateWidening(curve.R2, designVehicle);
    const points = generateChannelizingIsland(curve, laneWidth);
    if (points.length < 3) {
      showToast('建議路幅已達主半徑，無法向內偏移。請調整半徑。', 'error');
      return;
    }
    const island: IslandElement = { id: 'island-of-' + curve.id, type: 'island', outerCurveId: curve.id,
      points, hasHatching: true, laneWidth, designVehicle };
    saveHistory(elements);
    setElements(prev => [...prev.filter(el => el.id !== island.id), island]);
    selectItems([island]);
  };

  // 專案快照（存檔、自動儲存共用）
  const buildProjectData = () => ({
    version: '1.3.0',
    appMode,
    projectName,
    cad: {
      streetBrief:brief,
      intersectionPresets: presets,
      elements,
      R2,
      designVehicle,
    },
    bgImage,
    // 軌跡模擬：只存來源幾何與參數（version 2），結果載入後重新計算
    simulation: serializeSimulation(simStore.doc),
    settings: {
      snapToGrid,
      snapToEndpoint,
      snapToMidpoint,
      snapToNearest,
      snapToIntersection,
      showGrid,
      minorGridInterval,
      majorGridInterval,
      hiddenLayers,
      exportOptions,
    }
  });

  // 套用專案資料（開啟檔案、還原自動儲存共用）；回傳是否成功
  const applyProjectData = (json: any): boolean => {
    if (projectError(json)) return false;
    const simulation = json.simulation ? loadSimulation(json.simulation) : emptyDoc();
    setActiveTool('select');
    setStartHidden(true);
    pickingCorner.current = null;
    pickingSpace.current = null;
    pickingRefuge.current = null;
    skipDirtyRef.current = true;
    setAppMode(json.appMode === 'simulation' ? 'simulation' : 'cad');
    setProjectName(typeof json.projectName === 'string' ? json.projectName : '未命名路口配置');
    setElements(json.cad.elements);
    setBrief(readStreetBrief(json.cad.streetBrief));
    setPresets(readPresets(json.cad.intersectionPresets));
    setHistoryStack([]);
    setRedoStack([]);
    if (typeof json.cad.R2 === 'number') setR2(json.cad.R2);
    if (json.cad.designVehicle) setDesignVehicle(json.cad.designVehicle);
    setBgImage(json.bgImage ?? null);

    // 模擬軌跡：新版直接驗證，舊版（像素座標）自動轉換
    simStore.load(simulation);

    if (json.settings) {
      const st = json.settings;
      if (typeof st.snapToGrid === 'boolean') setSnapToGrid(st.snapToGrid);
      if (typeof st.snapToEndpoint === 'boolean') setSnapToEndpoint(st.snapToEndpoint);
      if (typeof st.snapToMidpoint === 'boolean') setSnapToMidpoint(st.snapToMidpoint);
      if (typeof st.snapToNearest === 'boolean') setSnapToNearest(st.snapToNearest);
      if (typeof st.snapToIntersection === 'boolean') setSnapToIntersection(st.snapToIntersection);
      if (typeof st.showGrid === 'boolean') setShowGrid(st.showGrid);
      if (typeof st.minorGridInterval === 'number') setMinorGridInterval(st.minorGridInterval);
      if (typeof st.majorGridInterval === 'number') setMajorGridInterval(st.majorGridInterval);
      setHiddenLayers(Array.isArray(st.hiddenLayers) ? st.hiddenLayers : []);
      if (st.exportOptions) setExportOptions(prev => ({ ...prev, ...st.exportOptions, excludedLayers: Array.isArray(st.exportOptions.excludedLayers) ? st.exportOptions.excludedLayers : [] }));
    }

    setSelectedElement(null);
    setSelectedElementIds([]);
    setSelectedAnchorIndices([]);
    setFitRequest(n => n + 1);
    return true;
  };

  // 儲存整個專案狀態為 JSON
  const handleSaveProject = () => {
    try {
      const jsonString = JSON.stringify(buildProjectData(), null, 2);
      const blob = new Blob([jsonString], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${projectFileBase()}.json`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      setIsDirty(false);
      showToast('已儲存專案檔（JSON）。', 'success');
    } catch (e) {
      console.error(e);
      showToast('儲存專案失敗。', 'error');
    }
  };

  // 匯入 JSON 專案檔
  const handleLoadProject = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const json = JSON.parse(e.target?.result as string);
        const problem = projectError(json);
        if (problem) {
          showToast(problem + ' 已保留目前圖面。', 'error');
          return;
        }
        const replace = () => {
          if (!applyProjectData(json)) return;
          setIsDirty(false);
          setAutosaveOffer(null);
          showToast('已開啟專案。', 'success');
        };
        if (isDirty || autosaveOffer) {
          setConfirmDialog({ title: '開啟其他專案？', message: '目前的變更或待還原的暫存將被取代。若需要保留，請先取消並下載專案。', confirmLabel: '取代並開啟', onConfirm: replace });
        } else replace();
      } catch (err) {
        console.error(err);
        showToast('無法讀取這個檔案，請選擇 WebTrafficCAD 的 JSON 專案檔。', 'error');
      }
    };
    reader.onerror = () => showToast('無法讀取檔案。已保留目前圖面。', 'error');
    reader.readAsText(file);
    event.target.value = '';
  };

  const downloadBlob = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  // 匯出 DXF：與畫布共用同一份幾何（具線寬、精確虛線、完整圖層）
  /** 匯出時一併輸出的模擬結果（依顯示設定決定要輸出的圖層） */
  const simExportPrims = () => {
    if (!exportOptions.includeSimulation) return [];
    const disp = simStore.doc.settings.display;
    return getSimulationPrimitives(simStore, { swept: true, buffer: disp.buffer, wheels: disp.wheelTracks, poses: disp.poses, annotations: exportOptions.includeAnnotations });
  };
  const hasSimExport = () => exportOptions.includeSimulation && exportableEntries(simStore).length > 0;

  const handleExportDXF = () => {
    if (elements.length === 0 && !hasSimExport()) {
      showToast('圖面上沒有物件，無法匯出 DXF。', 'error');
      return;
    }
    try {
      const dxfContent = exportElementsToDXF(exportElements, {
        monochrome: exportOptions.palette === 'mono',
        includeConstruction: exportOptions.includeConstruction,
        includeAnnotations: exportOptions.includeAnnotations,
        extraPrims: simExportPrims(),
      });
      downloadBlob(new Blob([dxfContent], { type: 'application/dxf' }), `${projectFileBase()}.dxf`);
      showToast('DXF 已匯出（單位：公尺，圖層依標線類型分層）', 'success');
    } catch (e) {
      console.error(e);
      showToast('匯出 DXF 失敗：' + (e as Error).message, 'error');
    }
  };

  // 匯出 PNG：與畫布共用同一份幾何，可選白底列印與圖框
  const handleExportPNG = async () => {
    if (elements.length === 0 && !bgImage && !hasSimExport()) {
      showToast('圖面上沒有物件，無法匯出 PNG。', 'error');
      return;
    }
    try {
      const o = exportOptions;
      const dataUrl = await renderElementsToPng(exportElements, {
        palette: o.palette,
        includeConstruction: o.includeConstruction,
        includeAnnotations: o.includeAnnotations,
        titleBlock: o.titleBlock,
        sheetSize: o.sheetSize,
        orientation: o.orientation,
        scale: o.scale,
        northDeg: o.northDeg,
        rotateToNorth: o.rotateToNorth,
        info: { drawingNo: o.drawingNo, designer: o.designer, drafter: o.drafter, checker: o.checker },
        title: projectName,
        bgImage,
        extraPrims: simExportPrims(),
        legend: exportOptions.includeSimulation ? simulationLegend(simStore) : undefined,
      });
      setExportedImage(dataUrl);
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = `${projectFileBase()}.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } catch (e) {
      showToast('匯出 PNG 失敗：' + (e as Error).message, 'error');
    }
  };

  // 匯出數量計算表（CSV，Excel 可直接開啟）
  const handleExportQuantities = () => {
    const rows = computeQuantities(visibleElements);
    if (rows.length === 0) {
      showToast('目前沒有可計算數量的標線。', 'error');
      return;
    }
    const lines = ['項目,物件數,實線長度(m),塗佈面積(m2)'];
    rows.forEach(r => lines.push(`${r.name},${r.count},${r.length.toFixed(2)},${r.area.toFixed(2)}`));
    const totalArea = rows.reduce((s, r) => s + r.area, 0);
    lines.push(`合計,,,${totalArea.toFixed(2)}`);
    downloadBlob(new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }), `${projectFileBase()}_數量表.csv`);
    showToast('數量計算表已匯出（CSV）', 'success');
  };

  // ---------- 複製／貼上／旋轉 ----------
  const clipboardRef = useRef<CadElement[]>([]);
  const pasteCountRef = useRef<number>(0);
  const [canPaste, setCanPaste] = useState<boolean>(false);
  const getSelectedElements = (): CadElement[] => {
    const ids = selectedElementIds.length > 0 ? selectedElementIds : (selectedElement ? [selectedElement.id] : []);
    const selected = new Set(ids);
    return visibleElements.filter(el => selected.has(el.id));
  };
  const [transformItems, setTransformItems] = useState<CadElement[]>([]);
  function selectionCenter(items: CadElement[]) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const item of items) {
      const b = getElementBoundingBox(item);
      minX = Math.min(minX, b.minX);
      minY = Math.min(minY, b.minY);
      maxX = Math.max(maxX, b.maxX);
      maxY = Math.max(maxY, b.maxY);
    }
    return { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
  }
  const [quickSelect, setQuickSelect] = useState(false);
  const [fitSelection, setFitSelection] = useState<CadElement[]>([]);
  const selectItems = (items: CadElement[], zoom = false) => {
    setActiveTool('select');
    setSelectedAnchorIndices([]);
    setSelectedElement(items[0] ?? null);
    setSelectedElementIds(items.length > 1 ? items.map(el => el.id) : []);
    if (zoom && items.length) setFitSelection([...items]);
    setQuickSelect(false);
  };
  const selectAllVisible = () => selectItems(visibleElements);
  const applyTransform = (result: CadElement[], copy: boolean) => {
    if (copy) addAndSelect(result);
    else {
      const updates = new Map(result.map(el => [el.id, el]));
      saveHistory(elements);
      setElements(elements.map(el => updates.get(el.id) ?? el));
      if (selectedElement) setSelectedElement(updates.get(selectedElement.id) ?? null);
    }
    setSelectedAnchorIndices([]);
    setTransformItems([]);
  };
  const cloneWithOffset = (els: CadElement[], d: number) =>
    transformSelection(els, { dx: d, dy: -d, degrees: 0, pivot: { x: 0, y: 0 }, copies: 1 });
  const addAndSelect = (added: CadElement[]) => {
    if (!added.length) return;
    saveHistory(elements);
    setElements(prev => [...prev, ...added]);
    setSelectedElement(added[0]);
    setSelectedElementIds(added.length > 1 ? added.map(el => el.id) : []);
    setActiveTool('select');
  };
  const handleContextAction = (action: 'copy' | 'paste' | 'duplicate' | 'transform' | 'rotate90' | 'rotate-90' | 'delete') => {
    const sel = getSelectedElements();
    if (action === 'copy') {
      if (!sel.length) return;
      clipboardRef.current = JSON.parse(JSON.stringify(sel));
      pasteCountRef.current = 0;
      setCanPaste(true);
      showToast(`已複製 ${sel.length} 個物件`, 'info');
    } else if (action === 'paste') {
      if (!clipboardRef.current.length) return;
      pasteCountRef.current += 1;
      addAndSelect(cloneWithOffset(clipboardRef.current, 2 * pasteCountRef.current));
    } else if (action === 'duplicate') {
      addAndSelect(cloneWithOffset(sel, 2));
    } else if (action === 'transform') {
      setTransformItems(sel);
    } else if (action === 'rotate90' || action === 'rotate-90') {
      if (!sel.length) return;
      applyTransform(transformSelection(sel, {
        dx: 0, dy: 0, pivot: selectionCenter(sel), degrees: action === 'rotate90' ? 90 : -90, copies: 0,
      }), false);
    } else if (action === 'delete') {
      if (!sel.length) return;
      saveHistory(elements);
      const ids = new Set(sel.map(el => el.id));
      setElements(prev => prev.filter(el => !ids.has(el.id)));
      setSelectedElement(null);
      setSelectedElementIds([]);
    }
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (appMode !== 'cad') return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (!(e.ctrlKey || e.metaKey)) return;
      const k = e.key.toLowerCase();
      if (k === 'a' && !e.shiftKey && !e.altKey && !(e.target instanceof HTMLSelectElement)) {
        e.preventDefault();
        selectAllVisible();
      } else if (k === 'c') handleContextAction('copy');
      else if (k === 'v') { e.preventDefault(); handleContextAction('paste'); }
      else if (k === 'd') { e.preventDefault(); handleContextAction('duplicate'); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // ---------- 自動儲存 ----------
  // 啟動時先讀取舊紀錄，避免空白畫布覆蓋尚未還原的專案。
  useEffect(() => {
    let active = true;
    loadAutosave().then(rec => {
      if (!active) return;
      const simPaths = rec?.project?.simulation?.paths?.length ?? rec?.project?.simulation?.simLockedPaths?.length ?? 0;
      if (rec && (rec.project.cad.elements.length || rec.project.bgImage || simPaths ||
          readPresets(rec.project.cad.intersectionPresets).length)) setAutosaveOffer(rec);
      setAutosaveReady(true);
    });
    return () => { active = false; };
  }, []);

  const revision = useMemo(() => ({}), [elements, bgImage, simDocVersion, projectName, hiddenLayers, presets, brief, exportOptions]);
  const previousRevision = useRef(revision);
  const hasEdits = useRef(false);
  useEffect(() => {
    if (revision !== previousRevision.current) {
      previousRevision.current = revision;
      hasEdits.current = true;
      if (skipDirtyRef.current) skipDirtyRef.current = false;
      else setIsDirty(true);
      setSaveState('pending');
    }
    if (!hasEdits.current || !autosaveReady || autosaveOffer) return;
    let active = true;
    const t = setTimeout(async () => {
      try {
        const status = await saveAutosave(buildProjectData());
        if (active) setSaveState(status);
      } catch {
        if (active) setSaveState('failed');
      }
    }, 1500);
    return () => { active = false; clearTimeout(t); };
  }, [revision, autosaveReady, autosaveOffer]);

  // 有未存檔的變更時，關閉或重新整理頁面前提醒
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!isDirty || (!brief.role && !brief.notes && !brief.waiting && !brief.space && !bgImage && elements.length === 0 && presets.length === 0 && simStore.doc.paths.length === 0)) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [isDirty, elements.length, presets.length, bgImage,brief]);

  const handleRestoreAutosave = () => {
    if (autosaveOffer && applyProjectData(autosaveOffer.project)) {
      setIsDirty(true);
      showToast(autosaveOffer.omittedBackground ? '已還原圖面。暫存不含底圖，請重新載入底圖。' : '已還原上次自動儲存的內容。', 'success');
    }
    setAutosaveOffer(null);
  };
  const handleDiscardAutosave = () => {
    clearAutosave();
    setAutosaveOffer(null);
  };

  // 圖層顯示：隱藏的圖層不繪製、不可選取、不匯出
  const visibleElements = useMemo(
    () => (hiddenLayers.length ? elements.filter(el => !hiddenLayers.includes(layerKeyOf(el))) : elements),
    [elements, hiddenLayers]
  );
  /** 匯出的物件：畫面顯示中、且未在匯出設定排除的圖層 */
  const exportElements = useMemo(
    () => (exportOptions.excludedLayers.length ? visibleElements.filter(el => !exportOptions.excludedLayers.includes(layerKeyOf(el))) : visibleElements),
    [visibleElements, exportOptions.excludedLayers]
  );
  // 隱藏庇護島僅影響出圖與顯示，實體島仍參與軌跡檢核。
  const islandIsHard = sim.doc.settings.islandIsHard;
  useEffect(() => {
    const physical = elements.filter(el => (el.type === 'island' && el.refuge && hiddenLayers.includes('refuge')) ||
      (el.type === 'Sidewalk' && hiddenLayers.includes(layerKeyOf(el))) ||
      (el.type === 'BuildingLine' && hiddenLayers.includes('BuildingLine')));
    simStore.setObstacles(buildObstacles([...visibleElements, ...physical], { islandIsHard }));
  }, [elements, hiddenLayers, visibleElements, islandIsHard]);

  const toggleLayer = (key: string) => {
    setHiddenLayers(prev => (prev.includes(key) ? prev.filter(k => k !== key) : [...prev, key]));
    setSelectedElement(null);
    setSelectedElementIds([]);
  };

  // ---------- 介面風格共用 ----------
  /** CAD 的車輛軌跡標線（貝茲）轉為模擬的鋼筆路徑，切換到軌跡模擬並選取 */
  const handleSimulateSmartPath = (el: any) => {
    const pts = el?.points || [];
    if (pts.length < 2) return;
    const cpL = el.cpLeft || pts, cpR = el.cpRight || pts;
    const nodes = pts.map((p: any, i: number) => ({
      p: { x: p.x, y: p.y },
      hIn: { x: (cpL[i]?.x ?? p.x) - p.x, y: (cpL[i]?.y ?? p.y) - p.y },
      hOut: { x: (cpR[i]?.x ?? p.x) - p.x, y: (cpR[i]?.y ?? p.y) - p.y },
      smooth: true,
    }));
    const vid = CAD_VEHICLE_MAP[(el.designVehicle || designVehicle) as CadDesignVehicle];
    const draft = simStore.newPathFor({ kind: 'pen', nodes });
    simStore.setDraft({ ...draft, name: `${draft.name}（由 CAD 引導線）`, vehicleIds: [vid] }, false);
    simStore.finishDraft(true);
    handleModeChange('simulation');
    simStore.setUi({ rightTab: 'result' });
    showToast('已建立模擬軌跡，可在右側查看檢核結果', 'success');
  };

  const handleModeChange = (mode: 'cad' | 'simulation') => {
    if (mode === 'cad') {
      // 離開模擬：繪製中的軌跡若已完整就完成，否則捨棄
      simStore.stop();
      if (simStore.ui.tool !== 'select') simStore.setTool('select');
      setAppMode('cad');
      return;
    }
    setAppMode('simulation');
    setActiveTool('select');
    setSelectedElement(null);
    setSelectedElementIds([]);
    if (!simTourSeen()) setShowSimTour(true);
  };

  const handleUploadBg = (file: File) => {
    const reader = new FileReader();
    reader.onload = (event) => {
      const src = event.target?.result as string;
      const img = new Image();
      img.onload = () => {
        setBgImage({
          src,
          x: 0,
          y: 0,
          widthMeters: img.width / 20,
          heightMeters: img.height / 20,
          opacity: 0.6,
          isCalibrated: false,
          pixelPerMeter: 20,
          fileName: file.name
        });
      };
      img.src = src;
    };
    reader.readAsDataURL(file);
  };


  // CAD 圖層面板：軌跡模擬結果的唯讀參考圖層
  const simRefLayerRow = sim.doc.paths.length > 0 ? (
    <div className="flex items-center justify-between gap-3 px-2 py-1.5 mt-2 rounded text-xs" style={{ border: '1px dashed var(--ui-border)' }}>
      <span>軌跡模擬結果（唯讀參考，{sim.doc.paths.length} 條）</span>
      <Toggle id="layer-sim-ref" on={sim.doc.settings.display.showInCad} onClick={() => simStore.setDisplay({ showInCad: !sim.doc.settings.display.showInCad })} />
    </div>
  ) : null;

  const hasToolConfig = activeTool === 'parking_space' || activeTool === 'parking_zone' || activeTool === 'road_arrow';
  const hasSelection = !!selectedElement || selectedElementIds.length > 0;

  // ---------- 狀態列：游標座標與比例直接寫入 DOM，避免每次移動滑鼠都重繪整個 App ----------
  const coordRef = useRef<HTMLSpanElement>(null);
  const scaleRef = useRef<HTMLSpanElement>(null);
  const handleCursorMove = useCallback((x: number, y: number, zoom: number) => {
    if (coordRef.current) coordRef.current.textContent = `${x.toFixed(3)}, ${y.toFixed(3)}`;
    if (scaleRef.current) {
      const n = 3780 / zoom;
      const m = Math.pow(10, Math.floor(Math.log10(n)) - 1);
      scaleRef.current.textContent = `比例 1:${Math.round(n / m) * m}`;
    }
  }, []);

  const [corner, setCorner] = useState<CornerDraft | null>(null);
  const [refuge, setRefuge] = useState<RefugeDraft | null>(null);
  const pickingCorner = useRef<CornerDraft | null>(null);
  const pickingRefuge = useRef<RefugeDraft | null>(null);
  const [space,setSpace]=useState<SpaceInput|null>(null);
  const pickingSpace=useRef<SpaceSettings|null>(null);
  const canDemo=!elements.length && !bgImage && !sim.doc.paths.length && !presets.length &&
    !historyStack.length && !redoStack.length && !sim.draft && !autosaveOffer && !brief.role && !brief.notes && !brief.waiting && !brief.space && !sim.doc.customVehicles.length;
  const openSpace=(sample=false)=>{
    if (sample&&!canDemo) return;
    simStore.stop();
    setDrawer(false);
    let drawing=elements;
    let settings=brief.space??{boundary:[],gap:simStore.doc.settings.bufferM,radius:0.65,built:[]};
    if (sample) {
      const {items,boundary}=wholeJunctionPlan();
      drawing=items;
      simStore.load(wholeJunctionPaths());
      setSimDocVersion(v=>v+1);
      setStartHidden(true);
      setElements(drawing);
      setHiddenLayers([]);
      selectItems([]);
      setFitRequest(n=>n+1);
      settings={boundary,gap:0.3,radius:0.65,built:[]};
      setBrief({role:0,notes:'四向各直行、左轉及右轉，僅小客車 12 條示意車流。以停止線和建築線圈出路口。請補足實際車種、車道和轉向，檢討穿越、等候及視距。',space:settings});
      setProjectName('全路口差集 · 四向轉向練習');
    }
    setSpace({data:auditInput(drawing,simStore.doc,simStore.getResults()),
      settings:{...settings,gap:Math.max(settings.gap,simStore.doc.settings.bufferM)}});
  };
  const openAudit=(example=false,curve=false)=>{
    simStore.stop();
    setDrawer(false);
    let drawing=elements;
    if (example) {
      if (!canDemo) return;
      const {doc,notes}=junctionExample();
      const base=dutchCases[0].options;
      drawing=curve?dutchPlan({...base,setback:6.5},blockFrame(base)):dutchPlan(base);
      setStartHidden(true);
      setBrief(curve?{role:0,waiting:{diameter:2,ring:0.2,keepCrossing:true},notes:notes+
        ' 保持主次道路四面示意建築線，退縮 6.5 m。島緣滾圓半徑上限 0.65 m。'}:{role:0,notes});
      if (projectName==='未命名路口配置') setProjectName(curve?'曲線庇護島 · 重算練習':'荷式路口 · 全圖淨距練習');
      setElements(drawing);
      setHiddenLayers([]);
      setHistoryStack([]);setRedoStack([]);
      selectItems([]);
      simStore.load(doc);
      setSimDocVersion(v=>v+1);
      setFitRequest(n=>n+1);
    }
    const data=auditInput(drawing,simStore.doc,simStore.getResults());
    if (curve) data.focusId=drawing.filter(e=>e.type==='island' && e.refuge?.templateRole==='median')[1]?.id;
    setAudit(data);
  };
  const openRefuge = (sample = false, original?: IslandElement) => {
    setDrawer(false);
    if (appMode !== 'cad') handleModeChange('cad');
    const example = sample ? refugeExample() : null;
    if (example) {
      setStartHidden(true);
      setProjectName('庇護島掃掠練習');
      simStore.load(example.doc);
      setSimDocVersion(v => v + 1);
      setFitRequest(n => n + 1);
    }
    const entries = exportableEntries(simStore);
    const design = original?.refuge;
    setRefuge({ entries, original, doc:simStore.doc, selected: selectedSources(design,entries),
      boundary: example?.boundary ?? design?.boundary ?? [], clearance: design?.clearance ?? sim.doc.settings.bufferM,
      radius: design?.radius,
      hidden: sim.doc.paths.length - new Set(entries.map(e => e.pathId)).size, example: sample });
  };
  const applyDesign = (el: CadElement, edit = false) => {
    if (edit) { saveHistory(elements); handleUpdateElement(el); }
    else handleAddElement(el);
    selectItems([el], true);
    setHiddenLayers(prev => prev.filter(key => key !== layerKeyOf(el)));
    setDrawer(false);
  };

  const canvasAreaEl = (
        <div className="flex-1 h-full min-w-0 relative flex flex-col">
          <CadCanvas
            wholeBoundary={activeTool==='refuge_area' && !!pickingSpace.current}
            refugeSources={activeTool === 'refuge_area' ? (pickingSpace.current ? exportableEntries(simStore).map(e=>e.key) : pickingRefuge.current?.selected) : undefined}
            onDesignPoints={(tool, pts) => {
              setActiveTool('select');
              if (tool === 'three_center_curve' && pickingCorner.current) {
                const p = placementFromPoints(pts[0], pts[1], pts[2]);
                setCorner({ ...pickingCorner.current, placement: { ...p, heading: +p.heading.toFixed(8), turn: +p.turn.toFixed(8) } });
              } else if (tool === 'refuge_area' && pickingSpace.current) {
                const settings=pickingSpace.current;
                pickingSpace.current=null;
                setSpace({data:auditInput(elements,simStore.doc,simStore.getResults()),
                  settings:{...settings,boundary:pts.length?pts:settings.boundary}});
              } else if (tool === 'refuge_area' && pickingRefuge.current) {
                const draft = pickingRefuge.current;
                pickingRefuge.current = null;
                if (draft.original && !elements.includes(draft.original)) {
                  showToast('圈選期間島體已變更。請重新選取庇護島。','error');
                  return;
                }
                setRefuge({ ...draft, boundary: pts.length ? pts : draft.boundary });
              }
            }}
            onContextAction={handleContextAction}
            canPaste={canPaste}
            canvasBackground="#1d2127"
            fitRequest={fitRequest}
            fitSelection={fitSelection}
            onCursorMove={handleCursorMove}
            hideStatusBar
            snapToIntersection={snapToIntersection}
            elements={visibleElements}
            onAddElement={handleAddElement}
            onUpdateElement={handleUpdateElement}
          onUpdateElements={handleUpdateElements}
          selectedElement={selectedElement}
          onSelectElement={setSelectedElement}
          selectedElementIds={selectedElementIds}
          onSelectElementIdsChange={setSelectedElementIds}
          selectedAnchorIndices={selectedAnchorIndices}
          setSelectedAnchorIndices={setSelectedAnchorIndices}
          activeTool={activeTool}
          setActiveTool={setActiveTool}
          parkingStampConfig={parkingStampConfig}
          setParkingStampConfig={setParkingStampConfig}
          parkingZoneConfig={parkingZoneConfig}
          roadArrowConfig={roadArrowConfig}
          setRoadArrowConfig={setRoadArrowConfig}
          R2={R2}
          designVehicle={designVehicle}
          snapToGrid={snapToGrid}
          snapToEndpoint={snapToEndpoint}
          snapToMidpoint={snapToMidpoint}
          snapToNearest={snapToNearest}
          onSaveHistoryBeforeDrag={handleSaveHistoryBeforeDrag}
          bgImage={bgImage}
          setBgImage={setBgImage}
          showGrid={showGrid}
          minorGridInterval={minorGridInterval}
          majorGridInterval={majorGridInterval}
          appMode={appMode}
          focusRequest={sim.focus}
          />
          {appMode === 'simulation' && <SimHud />}
        </div>
  );
  const propsPanelEl = (
              <PropsPanel
                projectName={projectName}
                selectedElement={selectedElement}
                R2={R2}
                setR2={setR2}
                designVehicle={designVehicle}
                setDesignVehicle={setDesignVehicle}
                onUpdateElement={handlePropsUpdateElement}
                onFlip={type => applyTransform(flipMarkings(getSelectedElements(), type), false)}
                onDeleteElement={handleDeleteElement}
                onAddElement={(el) => { handleAddElement(el); setSelectedElement(el); }}
                onGenerateIslandFromCurve={handleGenerateIslandFromCurve}
                onReviewPath={(pathId, vehicleId) => {
                  setDrawer(false);
                  handleModeChange('simulation');
                  simStore.selectPath(pathId);
                  simStore.setUi({ activeVehicleId: vehicleId, rightTab: 'result' });
                  if (narrow) setDrawer(true);
                  else setPanelHidden(false);
                }}
                onEditCorner={el => { setDrawer(false); setCorner(newCorner(el)); }}
                onEditRefuge={el => el.refuge?.fromJunction ? openSpace() : openRefuge(false,el)}
                onSimulatePath={handleSimulateSmartPath}
                onSaveHistory={handleSaveHistoryBeforeDrag}
                selectedAnchorIndices={selectedAnchorIndices}
                activeTool={activeTool}
                parkingStampConfig={parkingStampConfig}
                setParkingStampConfig={setParkingStampConfig}
                parkingZoneConfig={parkingZoneConfig}
                setParkingZoneConfig={setParkingZoneConfig}
                roadArrowConfig={roadArrowConfig}
                setRoadArrowConfig={setRoadArrowConfig}
                onClearSelectedAnchors={() => setSelectedAnchorIndices([])}
                onTranslateSelectedAnchors={(dx, dy) => {
                  if (!selectedElement) return;
                  handleSaveHistoryBeforeDrag();
                  const updated = { ...selectedElement } as any;
                  if (updated.points) {
                    const newPts = updated.points.map((pt: any, idx: number) => {
                      if (selectedAnchorIndices.includes(idx)) {
                        return { x: pt.x + dx, y: pt.y + dy };
                      }
                      return pt;
                    });
                    const newCpLeft = updated.cpLeft ? updated.cpLeft.map((pt: any, idx: number) => {
                      if (selectedAnchorIndices.includes(idx)) {
                        return { x: pt.x + dx, y: pt.y + dy };
                      }
                      return pt;
                    }) : [];
                    const newCpRight = updated.cpRight ? updated.cpRight.map((pt: any, idx: number) => {
                      if (selectedAnchorIndices.includes(idx)) {
                        return { x: pt.x + dx, y: pt.y + dy };
                      }
                      return pt;
                    }) : [];

                    let minR = updated.minRadius || 999;
                    if ('minRadius' in updated && newPts.length > 1) {
                      let calcMinR = Infinity;
                      for (let j = 0; j < newPts.length - 1; j++) {
                        const r = getBezierMinRadiusOfCurvature(
                          newPts[j], 
                          newCpRight[j] || newPts[j], 
                          newCpLeft[j + 1] || newPts[j + 1], 
                          newPts[j + 1]
                        );
                        if (r < calcMinR) calcMinR = r;
                      }
                      minR = calcMinR === Infinity ? 999 : calcMinR;
                    }

                    const limit = cadMinPathRadius(designVehicle);
                    const isValid = minR >= limit;

                    handleUpdateElement({
                      ...updated,
                      points: newPts,
                      cpLeft: newCpLeft,
                      cpRight: newCpRight,
                      minRadius: minR,
                      isValid
                    });
                  }
                }}
              />
  );
  const simRightPanelEl = <SimPanel projectName={projectName} />;

  const sharedOverlaysEl = (
    <>
      <ConfirmDialog dialog={confirmDialog} onClose={() => setConfirmDialog(null)} />
      {appMode === 'simulation' && showSimTour && <SimTour onClose={() => setShowSimTour(false)} />}
      <AutosaveBanner offer={autosaveOffer} onRestore={handleRestoreAutosave} onDiscard={handleDiscardAutosave} />

      {exportedImage && (
        <div className="fixed inset-0 bg-black/75 flex items-center justify-center p-4 z-[150]">
          <div className="bg-[#14161c] border border-zinc-800 rounded p-4 max-w-4xl w-full flex flex-col gap-3 shadow-xl">
            <div className="flex justify-between items-center pb-2 border-b border-zinc-800">
              <h3 className="text-sm font-bold text-white">PNG 預覽</h3>
              <button
                onClick={() => setExportedImage(null)}
                aria-label="關閉"
                className="text-zinc-400 hover:text-white p-1 rounded hover:bg-white/5 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-zinc-400">
              檔案已開始下載。若瀏覽器擋下載，可在預覽圖上按右鍵「另存圖片」，行動裝置請長按圖片。
            </p>

            <div className="flex-1 overflow-auto max-h-[60vh] border border-zinc-800 rounded bg-zinc-950 p-2 flex items-center justify-center">
              <img 
                src={exportedImage} 
                alt="WebTrafficCAD High Resolution Export" 
                className="max-h-full max-w-full object-contain" 
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-zinc-850">
              <a
                href={exportedImage}
                download={`TrafficCAD_Blueprint_${new Date().toISOString().slice(0, 10)}.png`}
                className="px-3.5 py-1.5 text-xs rounded flex items-center gap-1.5 cursor-pointer hover:brightness-90" style={{ background: "var(--ui-accent)", color: "var(--ui-accent-text)" }}
              >
                <Download className="w-3.5 h-3.5" /> 再次下載
              </a>
              <button
                onClick={() => setExportedImage(null)}
                className="px-3.5 py-1.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 hover:text-white text-xs rounded cursor-pointer"
              >
                關閉
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Embedded Elegant Toast notification */}
      {toast && (
        <div id="app-toast" role="status" className={`fixed bottom-[96px] left-1/2 -translate-x-1/2 z-[250] max-w-md bg-[#1b1d22] border border-zinc-700/70 text-zinc-100 pl-3 pr-1.5 py-2 rounded shadow-lg flex items-center gap-2.5`}>
          {toast.type === 'success' ? <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
            : toast.type === 'error' ? <AlertTriangle className="w-4 h-4 shrink-0 text-amber-400" />
            : <Info className="w-4 h-4 shrink-0 text-sky-400" />}
          <p className="text-xs leading-relaxed flex-1">{toast.message}</p>
          <button
            onClick={() => setToast(null)}
            aria-label="關閉"
            className="text-zinc-500 hover:text-zinc-200 p-1 rounded hover:bg-white/5 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </>
  );


  // ====================================================================
  // 製圖桌介面：選單列＋功能區＋畫布／性質面板＋指令列＋狀態列
  // ====================================================================
  const isCad = appMode === 'cad';
  const zoomToFit = () => setFitRequest(n => n + 1);
  const toolDef = ALL_TOOLS.find(t => t.id === activeTool);
  const simTool = sim.ui.tool;

  const editItems: MenuItem[] = [
    { label: '復原', shortcut: 'Ctrl+Z', onClick: isCad ? handleUndo : () => simStore.undo(), disabled: isCad ? historyStack.length === 0 : !sim.canUndo(), id: 'undo-btn' },
    { label: '重做', shortcut: 'Ctrl+Y', onClick: isCad ? handleRedo : () => simStore.redo(), disabled: isCad ? redoStack.length === 0 : !sim.canRedo(), id: 'redo-btn' },
    { label: '快速選取…', onClick: () => setQuickSelect(true), disabled: !isCad || !visibleElements.length },
    { label: '全選可見物件', shortcut: 'Ctrl+A', onClick: selectAllVisible, disabled: !isCad || !visibleElements.length },
    { label: '複製', shortcut: 'Ctrl+C', onClick: () => handleContextAction('copy'), disabled: !isCad || !hasSelection, separator: true },
    { label: '貼上', shortcut: 'Ctrl+V', onClick: () => handleContextAction('paste'), disabled: !isCad || !canPaste },
    { label: '快速複製', shortcut: 'Ctrl+D', onClick: () => handleContextAction('duplicate'), disabled: !isCad || !hasSelection },
    { label: '精確變換…', id: 'menu-transform-btn', onClick: () => handleContextAction('transform'), disabled: !isCad || !hasSelection },
    { label: '旋轉 90°', onClick: () => handleContextAction('rotate90'), disabled: !isCad || !hasSelection },
    { label: '刪除', shortcut: 'Del', onClick: () => handleContextAction('delete'), disabled: !isCad || !hasSelection, danger: true, separator: true },
  ];
  const menus: MenuDef[] = [
    {
      key: 'file', label: '檔案', items: [
        { label: '開啟專案…', onClick: () => fileInputRef.current?.click(), id: 'load-project-btn' },
        { label: '儲存專案（JSON）', onClick: handleSaveProject, id: 'save-project-btn' },
        { label: '設計十字路口…', disabled: !isCad, onClick: () => setDesigning(true), separator: true, id: 'menu-template-btn' },
        { label: isCad ? '清空畫布…' : '清除所有軌跡', onClick: () => (isCad ? handleClearCanvas() : simStore.clearAll()), danger: true, disabled: isCad ? elements.length === 0 : (sim.doc.paths.length === 0 && !sim.draft), id: 'menu-clear-btn' },
        { label: '匯出工程圖 PNG', onClick: handleExportPNG, separator: true },
        { label: '匯出 AutoCAD DXF', onClick: handleExportDXF },
        { label: '匯出數量計算表 CSV', onClick: handleExportQuantities, disabled: !isCad },
      ],
    },
    { key: 'edit', label: '編輯', items: editItems },
    {
      key: 'view', label: '檢視', items: [
        { label: '縮放全圖', onClick: zoomToFit },
        { label: '縮放至選取範圍', disabled: !isCad || !hasSelection, onClick: () => setFitSelection(getSelectedElements()) },
        { label: showGrid ? '隱藏網格' : '顯示網格', onClick: () => setShowGrid(!showGrid) },
        { label: '功能區：繪圖', onClick: () => switchTab('draw'), separator: true },
        { label: '功能區：檢視', onClick: () => switchTab('view') },
        { label: '功能區：輸出', onClick: () => switchTab('output') },
      ],
    },
    { key: 'help', label: '說明', items: [{ label: '快捷鍵', onClick: () => setShowHelp(true) }] },
  ];

  const modeSwitch = (
    <div className="flex sm:ml-3 rounded overflow-hidden shrink-0" style={{ border: '1px solid var(--ui-border)' }}>
      {([['cad', 'CAD 繪圖'], ['simulation', '軌跡模擬']] as const).map(([m, label]) => (
        <button key={m} id={`mode-${m}`} onClick={() => { setDrawer(false); handleModeChange(m); }} aria-pressed={appMode === m} className="whitespace-nowrap h-[28px] sm:h-[22px] px-1.5 sm:px-3 text-xs cursor-pointer"
          style={appMode === m ? { background: 'var(--ui-accent)', color: 'var(--ui-accent-text)' } : { color: 'var(--ui-muted)' }}>
          {label}
        </button>
      ))}
    </div>
  );
  const saveWarning = saveState === 'failed' || saveState === 'partial';
  const saveLabel = autosaveOffer ? '等待還原選擇'
    : saveState === 'failed' ? '自動暫存失敗'
    : saveState === 'partial' ? '暫存不含底圖'
    : !isDirty ? '已儲存'
    : saveState === 'saved' ? '已自動暫存' : '正在暫存…';
  const menuRight = (
    <>
      <input
        id="project-name-header"
        value={projectName}
        onChange={e => setProjectName(e.target.value)}
        className="hidden md:block bg-transparent text-xs outline-none px-1.5 h-[22px] w-40 text-right rounded hover:bg-white/5 focus:bg-white/5"
        style={{ color: 'var(--ui-text)' }}
        title="圖名（用於匯出檔名與圖框）"
        aria-label="圖名"
      />
      <span id="save-status" className="text-[11px] hidden lg:inline whitespace-nowrap ml-1" style={{ color: saveWarning ? '#f87171' : 'var(--ui-muted)' }}
        title={saveWarning ? '請立即另存專案 JSON 以保存完整內容' : isDirty ? '建議另存專案 JSON' : saveLabel}>
        ·　{saveLabel}
      </span>
      {modeSwitch}
    </>
  );

  const icon = (id: CadTool) => renderToolIcon(id);
  const selectIcon = <MousePointer2 />;
  const drawRibbon = isCad ? (
    <>
      <RibbonGroup title="選取">
        <RibbonBigButton id="tool-btn-select" icon={selectIcon} label="選取" active={activeTool === 'select'} onClick={() => setActiveTool('select')} title="選取與編輯（V）" />
        <RibbonButton id="quick-select-btn" icon={<ListFilter />} label="快速選取" title="依類型或圖層代碼篩選物件" disabled={!visibleElements.length} onClick={() => setQuickSelect(true)} />
        <RibbonButton icon={<Maximize />} label="縮放選取" title="縮放至選取範圍" disabled={!hasSelection} onClick={() => setFitSelection(getSelectedElements())} />
        <RibbonButton icon={<Move />} label="精確變換" title="位移、旋轉或等距複製" disabled={!hasSelection} onClick={() => handleContextAction('transform')} />
      </RibbonGroup>
      <RibbonGroup title="路口設計">
        <RibbonButton id="design-intersection" label="十字路口" icon={<Waypoints />} onClick={() => setDesigning(true)} />
        <RibbonButton id="design-corner" label="三心曲線" icon={<CornerDownRight />} active={activeTool === 'three_center_curve'} onClick={() => setCorner(newCorner())} />
        <RibbonButton id="design-space" label="全路口差集" title="從整個路口扣除所有車流，逐區檢討未掃掠空間" icon={<ScanLine/>} onClick={() => openSpace()} />
        <RibbonButton id="design-refuge" label="庇護島" title="依車輛軌跡圈選未掃掠範圍" icon={<Shield />} active={activeTool === 'refuge_area'} onClick={() => openRefuge()} />
        <RibbonButton id="design-street" label="街道規劃" icon={<Footprints/>} title="由建築線和車輛掃掠推算人行道" onClick={()=>setStreet(true)} />
        <RibbonButton id="design-audit" label="全圖淨距" icon={<ScanLine/>} title="檢查全圖實體與車身掃掠，預覽退讓建議" onClick={()=>openAudit()} />
        <RibbonButton id="design-dutch" label="荷式路口" icon={<Bike/>} title="自行車穿越退縮、轉角保護島與行人分段穿越" onClick={() => setDutch(true)} />
      </RibbonGroup>
      {TOOL_CATEGORIES.map(cat => (
        <RibbonGroup key={cat.key} title={cat.title}>
          {cat.tools.map(t => (
            <RibbonButton key={t.id} id={`tool-btn-${t.id}`} icon={icon(t.id)} label={t.label} title={t.desc} active={activeTool === t.id} onClick={() => setActiveTool(t.id)} />
          ))}
        </RibbonGroup>
      ))}
      <RibbonGroup title="修改">
        <RibbonButton icon={<Copy />} label="複製" title="Ctrl+C" disabled={!hasSelection} onClick={() => handleContextAction('copy')} />
        <RibbonButton icon={<ClipboardPaste />} label="貼上" title="Ctrl+V" disabled={!canPaste} onClick={() => handleContextAction('paste')} />
        <RibbonButton icon={<CopyPlus />} label="快速複製" title="Ctrl+D" disabled={!hasSelection} onClick={() => handleContextAction('duplicate')} />
        <RibbonButton icon={<RotateCcw />} label="旋轉 90°" disabled={!hasSelection} onClick={() => handleContextAction('rotate90')} />
        <RibbonButton icon={<RotateCw />} label="反轉 90°" disabled={!hasSelection} onClick={() => handleContextAction('rotate-90')} />
        <RibbonButton icon={<Trash2 />} label="刪除" title="Delete" disabled={!hasSelection} onClick={() => handleContextAction('delete')} />
      </RibbonGroup>
    </>
  ) : (
    <>
      <RibbonGroup title="選取">
        <RibbonBigButton id="sim-tool-select" icon={selectIcon} label="選取" active={simTool === 'select'} onClick={() => simStore.setTool('select')} title={SIM_SELECT_DEF.desc} />
      </RibbonGroup>
      <RibbonGroup title="道路設計">
        <RibbonButton id="sim-audit" label="全圖淨距" icon={<ScanLine/>} onClick={()=>openAudit()} disabled={!!sim.draft} title="逐項檢查實體衝突與退讓範圍"/>
        <RibbonButton label="庇護島" icon={<Shield />} onClick={() => openRefuge()} disabled={!!sim.draft} title="依完成的路徑在 CAD 圖面建立庇護島" />
      </RibbonGroup>
      <RibbonGroup title="繪製車輛軌跡">
        {SIM_TOOLS.map(t => (
          <RibbonButton key={t.id} id={`sim-tool-${t.id}`} icon={t.icon} label={`${t.label}（${t.key}）`} title={t.desc} active={simTool === t.id} onClick={() => simStore.setTool(t.id)} />
        ))}
      </RibbonGroup>
      <RibbonGroup title="檢核流程">
        {([['vehicle', '① 選車種'], ['path', '② 畫路徑'], ['result', '③ 看結果']] as const).map(([k, label]) => (
          <RibbonButton key={k} label={label} active={sim.ui.rightTab === k} onClick={() => {
            simStore.setUi({ rightTab: k });
            if (!panelOpen) togglePanel();
          }} />
        ))}
      </RibbonGroup>
    </>
  );

  const gridSelect = (label: string, value: number, options: number[], onChange: (n: number) => void, isDisabled?: (n: number) => boolean) => (
    <label className="flex items-center gap-1.5 h-[24px] px-1.5 text-xs whitespace-nowrap">
      <span style={{ color: 'var(--ui-muted)' }}>{label}</span>
      <select value={value} onChange={e => onChange(parseFloat(e.target.value))} className="h-[20px] text-xs rounded outline-none cursor-pointer" style={{ background: 'var(--ui-bg)', color: 'var(--ui-text)', border: '1px solid var(--ui-border)' }}>
        {options.map(n => <option key={n} value={n} disabled={isDisabled?.(n)}>{n === 0 ? '無' : `${n} m`}</option>)}
      </select>
    </label>
  );
  const viewRibbon = (
    <>
      <RibbonGroup title="視圖">
        <RibbonBigButton icon={<Maximize />} label="縮放全圖" onClick={zoomToFit} />
      </RibbonGroup>
      <RibbonGroup title="網格">
        <RibbonCheck label="顯示網格" checked={showGrid} onChange={() => setShowGrid(!showGrid)} />
        {gridSelect('細網格', minorGridInterval, [0, 0.2, 0.5, 1, 2], n => { setMinorGridInterval(n); if (n > 0 && n >= majorGridInterval) setMajorGridInterval(n * 5); })}
        {gridSelect('粗網格', majorGridInterval, [0, 2, 5, 10, 20], setMajorGridInterval, n => n !== 0 && minorGridInterval !== 0 && n <= minorGridInterval)}
      </RibbonGroup>
      <RibbonGroup title="物件鎖點">
        <RibbonCheck id="snap-endpoint" label="端點" checked={snapToEndpoint} onChange={() => setSnapToEndpoint(!snapToEndpoint)} />
        <RibbonCheck id="snap-midpoint" label="中點" checked={snapToMidpoint} onChange={() => setSnapToMidpoint(!snapToMidpoint)} />
        <RibbonCheck id="snap-intersection" label="交點" checked={snapToIntersection} onChange={() => setSnapToIntersection(!snapToIntersection)} />
        <RibbonCheck id="snap-nearest" label="最近點／垂足" checked={snapToNearest} onChange={() => setSnapToNearest(!snapToNearest)} />
        <RibbonCheck id="snap-grid" label="格點" checked={snapToGrid} onChange={() => setSnapToGrid(!snapToGrid)} />
      </RibbonGroup>
      <RibbonGroup title="底圖">
        {!bgImage ? (
          <label className="row-span-3 flex flex-col items-center justify-center gap-1 w-[76px] text-xs cursor-pointer hover:bg-white/5 [&_svg]:w-6 [&_svg]:h-6" style={{ color: 'var(--ui-text)' }}>
            <Upload />
            <span className="text-center leading-tight">上傳航照<br />或現況圖</span>
            <input id="bg-image-uploader" type="file" accept="image/*" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) handleUploadBg(f); e.target.value = ''; }} />
          </label>
        ) : (
          <>
            <span className="h-[24px] px-1.5 text-xs flex items-center max-w-[180px] truncate" style={{ color: 'var(--ui-muted)' }} title={bgImage.fileName}>{bgImage.fileName || '底圖'}（{bgImage.widthMeters.toFixed(0)}×{bgImage.heightMeters.toFixed(0)} m）</span>
            <label className="flex items-center gap-1.5 h-[24px] px-1.5 text-xs">
              <span style={{ color: 'var(--ui-muted)' }}>不透明度</span>
              <input type="range" min="0.1" max="1" step="0.05" value={bgImage.opacity || 0.6} onChange={e => { const n = parseFloat(e.target.value); setBgImage((prev: any) => prev ? { ...prev, opacity: n } : null); }} className="w-20" />
              <span className="font-mono w-8 text-right">{Math.round((bgImage.opacity || 0.6) * 100)}%</span>
            </label>
            <div className="flex">
              <RibbonButton icon={<Ruler />} label={activeTool === 'map_scale' ? '取消校正' : bgImage.isCalibrated ? '重新校正' : '校正比例'} active={activeTool === 'map_scale'} onClick={() => setActiveTool(activeTool === 'map_scale' ? 'select' : 'map_scale')} />
              <RibbonButton icon={<Trash2 />} label="移除" onClick={() => { setBgImage(null); if (activeTool === 'map_scale') setActiveTool('select'); }} />
            </div>
          </>
        )}
      </RibbonGroup>
    </>
  );

  const outputRibbon = (
    <>
      <RibbonGroup title="匯出">
        <RibbonBigButton id="export-png-btn" icon={<ImageIcon />} label="工程圖 PNG" onClick={handleExportPNG} />
        <RibbonBigButton id="export-dxf-btn" icon={<FileCode2 />} label="AutoCAD DXF" onClick={handleExportDXF} />
        {isCad && <RibbonBigButton id="export-csv-btn" icon={<Table />} label="數量表 CSV" onClick={handleExportQuantities} />}
      </RibbonGroup>
      <RibbonGroup title="出圖格式">
        <RibbonCheck id="export-sheet" label="標準圖框與標題欄" checked={exportOptions.titleBlock} onChange={() => setExportOpt('titleBlock', !exportOptions.titleBlock)} />
        <RibbonField label="圖紙">
          <select id="export-sheet-size" disabled={!exportOptions.titleBlock} value={exportOptions.sheetSize} onChange={e => setExportOpt('sheetSize', e.target.value as SheetSize)} className="h-[20px] text-xs rounded outline-none cursor-pointer disabled:opacity-40" style={fieldStyle}>
            {(['A4', 'A3', 'A2', 'A1'] as SheetSize[]).map(k => <option key={k} value={k}>{k}</option>)}
          </select>
          <select id="export-orientation" disabled={!exportOptions.titleBlock} value={exportOptions.orientation} onChange={e => setExportOpt('orientation', e.target.value as SheetOrientation)} className="h-[20px] text-xs rounded outline-none cursor-pointer disabled:opacity-40" style={fieldStyle}>
            <option value="landscape">橫式</option>
            <option value="portrait">直式</option>
          </select>
        </RibbonField>
        <RibbonField label="比例">
          <select id="export-scale" disabled={!exportOptions.titleBlock} value={exportOptions.scale} onChange={e => setExportOpt('scale', Number(e.target.value))} className="h-[20px] text-xs rounded outline-none cursor-pointer disabled:opacity-40" style={fieldStyle}>
            <option value={0}>自動（放得下的最大比例）</option>
            {STANDARD_SCALES.map(n => <option key={n} value={n}>1:{n}</option>)}
          </select>
        </RibbonField>
        <RibbonField label="配色">
          <select id="export-palette" value={exportOptions.palette} onChange={e => setExportOpt('palette', e.target.value as PaletteName)} className="h-[20px] text-xs rounded outline-none cursor-pointer" style={fieldStyle}>
            <option value="print">白底彩色</option>
            <option value="mono">白底黑白</option>
            <option value="screen">深色簡報</option>
          </select>
        </RibbonField>
      </RibbonGroup>
      <RibbonGroup title="內容">
        <ExportLayerPicker
          elements={elements}
          hidden={hiddenLayers}
          excluded={exportOptions.excludedLayers}
          onChange={v => setExportOpt('excludedLayers', v)}
          includeSimulation={exportOptions.includeSimulation}
          onToggleSimulation={() => setExportOpt('includeSimulation', !exportOptions.includeSimulation)}
          hasSimulation={exportableEntries(simStore).length > 0}
        />
        <RibbonCheck label="尺寸標註" checked={exportOptions.includeAnnotations} onChange={() => setExportOpt('includeAnnotations', !exportOptions.includeAnnotations)} />
        <RibbonCheck label="輔助線／輔助圓" checked={exportOptions.includeConstruction} onChange={() => setExportOpt('includeConstruction', !exportOptions.includeConstruction)} />
      </RibbonGroup>
      <RibbonGroup title="方位">
        <RibbonField label="北方">
          <input id="export-north-deg" type="number" step={1} value={exportOptions.northDeg} aria-label="北方角度"
            onChange={e => setExportOpt('northDeg', Number.isFinite(e.target.valueAsNumber) ? e.target.valueAsNumber : 0)}
            title="北方相對圖面正上方的角度（順時針，度）" className="h-[20px] px-1.5 text-xs rounded outline-none w-[64px]" style={fieldStyle} />
          <span style={{ color: 'var(--ui-muted)' }}>° 順時針</span>
        </RibbonField>
        <RibbonCheck id="export-rotate-north" label="旋轉圖面使北方朝上" checked={exportOptions.rotateToNorth} onChange={() => setExportOpt('rotateToNorth', !exportOptions.rotateToNorth)} />
        <span className="h-[24px] px-1.5 text-[11px] flex items-center whitespace-nowrap" style={{ color: 'var(--ui-muted)' }}>
          {exportOptions.rotateToNorth ? '圖面旋轉，指北針朝上（僅 PNG）' : '只轉指北針，圖面不動'}
        </span>
      </RibbonGroup>
      <RibbonGroup title="標題欄">
        <RibbonField label="圖名">
          <input id="project-name-input" value={projectName} onChange={e => setProjectName(e.target.value)} aria-label="圖名" className="h-[20px] px-1.5 text-xs rounded outline-none w-40" style={fieldStyle} />
        </RibbonField>
        <RibbonField label="圖號">
          <input id="export-drawing-no" value={exportOptions.drawingNo} onChange={e => setExportOpt('drawingNo', e.target.value)} aria-label="圖號" className="h-[20px] px-1.5 text-xs rounded outline-none w-40" style={fieldStyle} />
        </RibbonField>
        <RibbonField label="設計">
          <input id="export-designer" value={exportOptions.designer} onChange={e => setExportOpt('designer', e.target.value)} aria-label="設計" className="h-[20px] px-1.5 text-xs rounded outline-none w-28" style={fieldStyle} />
        </RibbonField>
        <RibbonField label="繪圖">
          <input id="export-drafter" value={exportOptions.drafter} onChange={e => setExportOpt('drafter', e.target.value)} aria-label="繪圖（繪製人）" placeholder="繪製人" className="h-[20px] px-1.5 text-xs rounded outline-none w-28" style={fieldStyle} />
        </RibbonField>
        <RibbonField label="校核">
          <input id="export-checker" value={exportOptions.checker} onChange={e => setExportOpt('checker', e.target.value)} aria-label="校核" className="h-[20px] px-1.5 text-xs rounded outline-none w-28" style={fieldStyle} />
        </RibbonField>
      </RibbonGroup>
    </>
  );

  // ---------- 右側：性質（上）＋圖層／數量（下） ----------
  const selectionLabel = selectedElementIds.length > 1
    ? `${selectedElementIds.length} 個物件`
    : selectedElement
      ? `${MARKING_NAMES[selectedElement.type === 'island' ? layerKeyOf(selectedElement) : selectedElement.type] || selectedElement.type}（1）`
      : hasToolConfig && toolDef ? `${toolDef.label}：放置參數` : '未選取物件';
  const rightPanel = isCad ? (
    <div id="right-property-panel" className="w-[300px] shrink-0 h-full flex flex-col min-h-0" style={{ background: 'var(--ui-surface)', borderLeft: '1px solid var(--ui-border)' }}>
      <div className="flex items-center justify-between h-[28px] px-2.5 shrink-0 text-xs" style={{ background: 'var(--ui-ribbon)', borderBottom: '1px solid var(--ui-border)' }}>
        <span className="font-bold" style={{ color: 'var(--ui-strong)' }}>性質</span>
        <span className="truncate ml-2" style={{ color: 'var(--ui-muted)' }}>{selectionLabel}</span>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto">
        {hasSelection || hasToolConfig ? propsPanelEl : (
          <div className="p-4 text-xs leading-relaxed" style={{ color: 'var(--ui-muted)' }}>
            點選圖面上的物件，即可在這裡修改尺寸、座標與規格。
            <ul className="mt-2 space-y-0.5">
              <li>框選可一次選取多個物件</li>
              <li>Delete 刪除；Ctrl+C／V／D 複製、貼上、快速複製</li>
              <li>繪製時按 Shift 鎖定水平／垂直</li>
            </ul>
          </div>
        )}
      </div>
      <div className={`${layersCollapsed ? '' : 'h-[38%] min-h-[180px]'} shrink-0 flex flex-col`} style={{ borderTop: '1px solid var(--ui-border)' }}>
        <div className="flex items-end h-[26px] pl-1.5 pr-1 shrink-0" style={{ background: 'var(--ui-ribbon)', borderBottom: layersCollapsed ? 'none' : '1px solid var(--ui-border)' }}>
          {([['layers', '圖層'], ['qty', '數量']] as const).map(([k, label]) => {
            const active = bottomTab === k && !layersCollapsed;
            return (
              <button key={k} id={`right-tab-${k}`} onClick={() => { setBottomTab(k); setLayersCollapsed(false); }} className="h-[24px] px-3 text-xs rounded-t cursor-pointer -mb-px"
                style={active ? { background: 'var(--ui-surface)', color: 'var(--ui-strong)', border: '1px solid var(--ui-border)', borderBottomColor: 'var(--ui-surface)' } : { color: 'var(--ui-muted)', border: '1px solid transparent' }}>
                {label}
              </button>
            );
          })}
          <button id="toggle-layers-panel" onClick={() => setLayersCollapsed(!layersCollapsed)} title={layersCollapsed ? '展開' : '收合'} aria-label={layersCollapsed ? '展開圖層面板' : '收合圖層面板'} aria-expanded={!layersCollapsed}
            className="ml-auto self-center w-6 h-6 flex items-center justify-center rounded cursor-pointer hover:bg-white/5" style={{ color: 'var(--ui-muted)' }}>
            {layersCollapsed ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>
        </div>
        {!layersCollapsed && (
          <div className="flex-1 min-h-0 overflow-y-auto p-1.5">
            {bottomTab === 'layers'
              ? <LayerPanel elements={elements} hidden={hiddenLayers} onToggle={toggleLayer} onSelect={key => selectItems(visibleElements.filter(el => layerKeyOf(el) === key))} onShowAll={() => setHiddenLayers([])} extra={simRefLayerRow} />
              : <div className="p-1"><QuantityPanel elements={visibleElements} onExport={handleExportQuantities} /></div>}
          </div>
        )}
      </div>
    </div>
  ) : (
    <div id="right-property-panel" className="w-[320px] shrink-0 h-full flex flex-col min-h-0" style={{ background: 'var(--ui-surface)', borderLeft: '1px solid var(--ui-border)' }}>
      <div className="flex-1 min-h-0 overflow-y-auto">{simRightPanelEl}</div>
    </div>
  );

  const statusToggles: StatusToggle[] = [
    { label: '網格', on: showGrid, onClick: () => setShowGrid(!showGrid), title: '顯示網格' },
    { label: '格點鎖點', on: snapToGrid, onClick: () => setSnapToGrid(!snapToGrid) },
    { label: '端點', on: snapToEndpoint, onClick: () => setSnapToEndpoint(!snapToEndpoint), title: '端點鎖點' },
    { label: '中點', on: snapToMidpoint, onClick: () => setSnapToMidpoint(!snapToMidpoint), title: '中點鎖點' },
    { label: '交點', on: snapToIntersection, onClick: () => setSnapToIntersection(!snapToIntersection), title: '交點鎖點' },
    { label: '最近點', on: snapToNearest, onClick: () => setSnapToNearest(!snapToNearest), title: '最近點／垂足鎖點' },
  ];

  const fileInput = <input type="file" ref={fileInputRef} accept=".json" onChange={handleLoadProject} style={{ display: 'none' }} />;
  const arrowBar = isCad && activeTool === 'road_arrow' && (
    <ArrowTypeBar value={roadArrowConfig.arrowType} onChange={(t) => setRoadArrowConfig({ ...roadArrowConfig, arrowType: t as any })} style={{ top: 12 }} />
  );

  return (
    <div id="webtrafficcad-app-root" className="ui-drafting flex flex-col h-dvh w-screen overflow-hidden text-xs" style={{ background: 'var(--ui-bg)', color: 'var(--ui-text)' }}>
      {fileInput}
      <MenuBar logoSrc={logoUrl} menus={menus} right={menuRight} />
      <RibbonTabs tabs={[['draw', '繪圖'], ['view', '檢視'], ['output', '輸出']]} value={ribbonTab} onChange={k => switchTab(k as typeof ribbonTab)}>
        <div className="ml-auto flex items-center gap-1 self-center">
          <button id="toggle-ribbon" aria-expanded={!ribbonHidden} aria-controls="ribbon"
            aria-label={ribbonHidden ? '展開功能區' : '收合功能區'} title={ribbonHidden ? '展開功能區' : '收合功能區'}
            className="flex items-center justify-center rounded w-8 h-6 hover:bg-white/10" onClick={() => setRibbonHidden(v => !v)}>
            {ribbonHidden ? <ChevronDown size={16} /> : <ChevronUp size={16} />}
          </button>
          <button id="toggle-side-panel" aria-controls="right-property-panel" aria-expanded={panelOpen}
            className="flex items-center justify-center px-2 gap-1 rounded h-6 hover:bg-white/10 aria-expanded:bg-white/10"
            onClick={togglePanel}><PanelRight size={15} />{isCad ? '性質' : '模擬面板'}</button>
        </div>
      </RibbonTabs>
      {!ribbonHidden && <Ribbon key={ribbonTab}>{ribbonTab === 'draw' ? drawRibbon : ribbonTab === 'view' ? viewRibbon : outputRibbon}</Ribbon>}
      {saveWarning && !autosaveOffer && (
        <div role="alert" id="save-warning" className="flex items-center justify-center gap-3 px-3 py-1.5 bg-amber-950 text-amber-100 border-b border-amber-600/40">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{saveState === 'partial' ? '暫存空間不足，備份未包含底圖。' : '無法自動暫存，請在離開前下載專案。'}</span>
          <button onClick={handleSaveProject} className="shrink-0 rounded bg-amber-200 text-amber-950 px-3 py-1 font-semibold">下載完整 JSON</button>
        </div>
      )}
      <div className="flex flex-1 min-h-0 relative">
        <div className="flex-1 min-w-0 h-full relative flex">
          {canvasAreaEl}
          {arrowBar}
          {isCad && !startHidden && autosaveReady && !autosaveOffer && !presets.length && !elements.length && !bgImage && !sim.doc.paths.length && activeTool === 'select' && (
            <StartDrawing whole={canDemo ? ()=>openSpace(true):undefined} curve={canDemo ? ()=>openAudit(true,true) : undefined} audit={canDemo ? ()=>openAudit(true) : undefined} street={()=>setStreet(true)} create={() => setDesigning(true)} dutch={() => setDutch(true)} dismiss={() => setStartHidden(true)}
              open={() => fileInputRef.current?.click()} sample={() => openRefuge(true)} />
          )}
        </div>
        {panelOpen && !narrow && rightPanel}
        {drawer && narrow && <div id="mobile-panel" className="fixed inset-0 z-[80] flex justify-end">
          <button className="absolute inset-0 bg-black/40" aria-label="返回畫布" onClick={() => setDrawer(false)} />
          <aside role="dialog" aria-modal="true" aria-label={isCad ? '性質與圖層' : '軌跡模擬'}
            className="relative flex flex-col w-[min(340px,92vw)] shadow-xl bg-[var(--ui-surface)]"
            onKeyDown={e => {
              e.stopPropagation();
              if (e.key === 'Escape') setDrawer(false);
            }}>
            <div className="flex items-center justify-between px-3 h-10 shrink-0 border-b border-white/10">
              <strong>{isCad ? '性質與圖層' : '軌跡模擬'}</strong>
              <button autoFocus aria-label="關閉側邊面板" className="p-2" onClick={() => setDrawer(false)}><X size={18} /></button>
            </div>
            {rightPanel}
          </aside>
        </div>}
      </div>
      <StatusBar coordRef={coordRef} scaleRef={scaleRef} toggles={statusToggles} right={<span className="whitespace-nowrap shrink-0 pr-1">單位 公尺</span>} />
      {quickSelect && <QuickSelect items={visibleElements} selected={getSelectedElements()}
        onClose={() => setQuickSelect(false)} onApply={selectItems} />}
      {!!transformItems.length && <TransformDialog items={transformItems} center={selectionCenter(transformItems)}
        onClose={() => setTransformItems([])} onApply={applyTransform} />}
      {corner && <CornerDesigner initial={corner} onClose={() => setCorner(null)}
        onPick={draft => {
          pickingCorner.current = draft;
          setCorner(null);
          selectItems([]);
          setActiveTool('three_center_curve');
        }}
        onApply={el => {
          applyDesign({ ...el, id: el.id || newId('curve') }, !!el.id);
          setCorner(null);
        }}
        onExport={csv => downloadBlob(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `${projectFileBase()}_三心曲線.csv`)} />}
      {refuge && <RefugeDesigner initial={refuge} onClose={() => {
        if (refuge.original) selectItems([refuge.original]);
        setRefuge(null);
      }}
        onExport={(csv,outline) => downloadBlob(new Blob([csv], { type:'text/csv;charset=utf-8' }), `${projectFileBase()}_${outline?'輪廓座標':'庇護島比較'}.csv`)}
        onSim={() => { setRefuge(null); handleModeChange('simulation'); }}
        onDraw={draft => {
          pickingSpace.current = null;
          pickingRefuge.current = draft;
          setRefuge(null);
          selectItems([]);
          setActiveTool('refuge_area');
        }}
        onApply={island => {
          applyDesign(island, !!refuge.original);
          if (!sim.doc.settings.display.showInCad) simStore.setDisplay({ showInCad: true });
          setRefuge(null);
        }} />}
      {space && <JunctionSpace initial={space} minimum={brief.waiting?targetDiameter(brief.waiting):undefined}
        onClose={()=>setSpace(null)} onSim={()=>{setSpace(null);handleModeChange('simulation')}}
        onCsv={csv=>downloadBlob(new Blob([csv],{type:'text/csv;charset=utf-8'}),projectFileBase()+'_全路口差集.csv')}
        onDraw={s=>{pickingRefuge.current=null;pickingSpace.current=s;setSpace(null);selectItems([]);setActiveTool('refuge_area')}}
        onSave={(s,items,update=false)=>{
          if (space.data.elements!==elements) return;
          if (items.length||JSON.stringify(s)!==JSON.stringify(brief.space)) saveHistory(elements);
          setBrief(prev=>({...prev,space:s}));
          if (items.length) {
            const updates=new Map(items.map(item=>[item.id,item]));
            setElements(prev=>update?prev.map(e=>updates.get(e.id)??e):[...prev,...items]);
            selectItems([]);
            // 用邊界決定視野，避免長引道縮小路口，並保持新島的曲線輪廓清晰。
            setFitSelection([{type:'BuildingLine',id:'space-view',points:s.boundary}]);
            setHiddenLayers(prev=>prev.filter(k=>k!=='refuge'));
          }
          setSpace(null);
          showToast(items.length?(update?'已更新 ':'已建立 ')+items.length+' 座曲線島，請核對通行及等候空間。':'已保留路口範圍與分區註記。','success');
        }}/>}
      {audit && <ClearanceAudit rule={brief.waiting} onRule={waiting=>setBrief(previous=>({...previous,waiting}))} input={audit} canDemo={canDemo} hidden={hiddenLayers} projectName={projectName}
        onClose={()=>setAudit(null)} onAction={action=>{
          if (action==='demo') {openAudit(true);return;}
          setAudit(null);
          handleModeChange('simulation');
        }}
        onExport={(data,type)=>downloadBlob(new Blob([data],{type:'text/'+type+';charset=utf-8'}),projectFileBase()+'_全圖淨距.'+type)}
        onTrace={(pathId,vehicleId)=>{
          setAudit(null);handleModeChange('simulation');
          simStore.selectPath(pathId);simStore.setUi({activeVehicleId:vehicleId,rightTab:'result'});
          if(narrow)setDrawer(true);else setPanelHidden(false);
        }}
        onLocate={id=>{
          const item=elements.find(e=>e.id===id);
          if(!item)return;
          setAudit(null);handleModeChange('cad');
          setHiddenLayers(prev=>prev.filter(k=>k!==layerKeyOf(item)));
          selectItems([item],true);
        }}
        onApply={items=>{
          if (!items.length || audit.elements!==elements) return;
          const updates=new Map(items.map(item=>[item.id,item]));
          saveHistory(elements);
          setElements(prev=>prev.map(e=>updates.get(e.id) ?? e));
          handleModeChange('cad');
          setAudit(null);
          selectItems(items.filter(e=>!hiddenLayers.includes(layerKeyOf(e))),true);
          showToast('已更新 '+items.length+' 個實體。請核對行人等候與通行空間，可一次復原。','success');
        }}/>}
      {street && <StreetDesigner elements={elements} entries={exportableEntries(simStore)}
        hidden={sim.doc.paths.length-new Set(exportableEntries(simStore).map(e=>e.pathId)).size}
        selected={getSelectedElements().find(el=>el.type==='BuildingLine')?.id}
        brief={brief} onBrief={setBrief} onClose={()=>setStreet(false)}
        canSample={!elements.length && !bgImage && !sim.doc.paths.length && !presets.length}
        onAction={(action,items,replace)=>{
          if (action==='sample') {
            const {line,doc}=streetExample();
            setStartHidden(true);
            setProjectName('街角人行道練習');
            simStore.load(doc);
            setSimDocVersion(v=>v+1);
            applyDesign(line);
            return;
          }
          setStreet(false);
          setDrawer(false);
          if (action==='line') { setStartHidden(true);selectItems([]);setActiveTool('BuildingLine'); }
          if (action==='dutch') setDutch(true);
          if (action==='corner') setCorner(newCorner());
          if (action==='sim') handleModeChange('simulation');
          if (action==='refuge') openRefuge();
          if (action==='walk' && items?.length) {
            if (replace?.length) {
              saveHistory(elements);
              setElements([...elements.filter(e=>!replace.includes(e.id)),...items]);
              selectItems(items);
            } else addAndSelect(items);
            setFitSelection(items);
            setHiddenLayers(prev=>prev.filter(key=>key!=='Sidewalk'));
            showToast('已建立人行道。請確認與出入口、行穿線及自行車道的銜接。','info');
          }
        }}/>}
      {dutch && <DutchDesigner elements={elements} onClose={() => setDutch(false)}
        onStudy={!canDemo?undefined:({items,doc,boundary,trimmed},o)=>{
          simStore.stop();simStore.load(doc);
          setSimDocVersion(v=>v+1);setStartHidden(true);setDutch(false);setDrawer(false);
          setElements(items);selectItems([]);setHiddenLayers([]);setFitRequest(n=>n+1);
          setProjectName('荷蘭空照推演');
          const settings={boundary,gap:0.3,radius:0.65,built:[],diameter:2.4};
          setBrief({role:0,notes:`空照推演，正交近似。直行車道寬 ${o.lane} m、退縮 ${o.setback} m、自行車 R${o.bikeRadius} m。前軸左轉 R12.2、右轉 R12.8 m。依掃掠修整 ${trimmed} 處鋪面。需另核對視距、行穿線連通、車種與號誌。`,space:settings});
          setSpace({data:auditInput(items,doc,simStore.getResults()),settings});
        }} onApply={items => {
        applyIntersection(items,elements.length>0);
        setHiddenLayers(prev=>prev.filter(layer=>!items.some(el=>layerKeyOf(el)===layer)));
        setDutch(false);
        showToast('已建立荷式路口。請依實際車輛軌跡檢核島形。','info');
      }}/>}
      {designing && <IntersectionDesigner presets={presets} onPresetsChange={setPresets} elements={elements} hiddenLayers={hiddenLayers}
        onExport={csv => downloadBlob(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `${projectFileBase()}_方案比較.csv`)}
        onClose={() => setDesigning(false)} onApply={applyIntersection} />}
      {showHelp && <HelpDialog onClose={() => setShowHelp(false)} />}
      {sharedOverlaysEl}
    </div>
  );
}

function HelpDialog({ onClose }: { onClose: () => void }) {
  const rows: [string, string][] = [
    ['V', '選取工具'], ['Enter／雙擊', '完成目前線段'], ['Esc', '第一次：完成或放棄目前繪製；第二次：回到選取'],
    ['Shift', '繪製時鎖定水平／垂直；旋轉時每 15°'], ['Space＋拖曳／中鍵', '平移畫面'], ['Ctrl+Z／Ctrl+Y', '復原／重做'],
    ['Ctrl+A', '全選可見物件'], ['Ctrl+C／V／D', '複製／貼上／快速複製'], ['Delete', '刪除選取物件'],
  ];
  const sim: [string, string][] = [
    ['P／I／N／B', '點選＋半徑／路口轉彎／鋼筆／筆刷'], ['Enter、雙擊、右鍵', '完成目前軌跡'], ['Backspace', '刪除上一點或選取的節點'],
    ['Space（單按）', '播放／暫停'], ['Shift', '以 15° 鎖定方向'], ['Alt', '鋼筆：拖曳手柄做尖角'],
  ];
  const table = (title: string, data: [string, string][]) => (
    <div>
      <div className="font-bold mb-1.5" style={{ color: 'var(--ui-strong)' }}>{title}</div>
      {data.map(([k, v]) => (
        <div key={k} className="flex gap-3 py-[3px]" style={{ borderTop: '1px solid var(--ui-border)' }}>
          <span className="font-mono w-32 shrink-0">{k}</span><span style={{ color: 'var(--ui-muted)' }}>{v}</span>
        </div>
      ))}
    </div>
  );
  return (
    <div className="fixed inset-0 z-[400] bg-black/60 flex items-center justify-center p-4" onClick={onClose}>
      <div id="help-dialog" className="w-full max-w-2xl p-5 rounded shadow-lg text-xs space-y-4" style={{ background: 'var(--ui-surface)', border: '1px solid var(--ui-border)', color: 'var(--ui-text)' }} onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold" style={{ color: 'var(--ui-strong)' }}>快捷鍵</h3>
          <button onClick={onClose} aria-label="關閉" className="p-1 rounded hover:bg-white/5 cursor-pointer"><X className="w-4 h-4" /></button>
        </div>
        <div className="grid md:grid-cols-2 gap-5">
          {table('CAD 繪圖', rows)}
          {table('軌跡模擬', sim)}
        </div>
      </div>
    </div>
  );
}
