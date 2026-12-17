import type { LiveEvent } from "@kami/core/api";
import { EventEmitter } from "node:events";

interface BusEvents {
  live: [LiveEvent];
  settings: [string];
  perms: [string];
}

export class EventBus extends EventEmitter<BusEvents> {
  constructor() {
    super();
    this.setMaxListeners(100);
  }
}
