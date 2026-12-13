import { findRefuges, type RefugeInput } from './refuge';

self.onmessage = (event: MessageEvent<RefugeInput>) => self.postMessage(findRefuges(event.data));
