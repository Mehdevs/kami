import type { ComponentHandler } from "./types";

export class ComponentRouter {
  private handlers = new Map<string, ComponentHandler>();

  /** `prefix` ne doit pas contenir `:`. Le customId complet est `prefix:arg1:arg2…`. */
  register(prefix: string, handler: ComponentHandler): void {
    if (prefix.includes(":")) throw new Error(`Préfixe de composant invalide : ${prefix}`);
    if (this.handlers.has(prefix)) throw new Error(`Préfixe de composant déjà utilisé : ${prefix}`);
    this.handlers.set(prefix, handler);
  }

  resolve(customId: string): { handler: ComponentHandler; args: string[] } | null {
    const [prefix, ...args] = customId.split(":");
    const handler = this.handlers.get(prefix!);
    return handler ? { handler, args } : null;
  }

  static id(prefix: string, ...args: (string | number)[]): string {
    const id = [prefix, ...args].join(":");
    if (id.length > 100) throw new Error(`customId trop long (${id.length}) : ${id}`);
    return id;
  }
}

export const cid = ComponentRouter.id;
