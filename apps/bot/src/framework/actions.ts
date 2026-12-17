import { type ActionName, type ActionParsed, actionSchemas } from "@kami/core/api";
import type { Guild } from "discord.js";
import type { Kami } from "./kami";

export interface ActionContext<N extends ActionName> {
  guild: Guild;
  input: ActionParsed<N>;
  /** ID Discord de l'utilisateur du dashboard qui a déclenché l'action. */
  actorId: string;
  kami: Kami;
}

type Handler<N extends ActionName> = (ctx: ActionContext<N>) => Promise<unknown>;

export class ActionRegistry {
  private handlers = new Map<ActionName, Handler<ActionName>>();

  register<N extends ActionName>(name: N, handler: Handler<N>): void {
    if (this.handlers.has(name)) throw new Error(`Action déjà enregistrée : ${name}`);
    this.handlers.set(name, handler as unknown as Handler<ActionName>);
  }

  has(name: string): name is ActionName {
    return this.handlers.has(name as ActionName);
  }

  list(): ActionName[] {
    return [...this.handlers.keys()];
  }

  async run(name: ActionName, guild: Guild, rawInput: unknown, actorId: string, kami: Kami): Promise<unknown> {
    const handler = this.handlers.get(name);
    if (!handler) throw new Error(`Action inconnue : ${name}`);
    const input = actionSchemas[name].parse(rawInput ?? {});
    return handler({ guild, input: input as ActionParsed<ActionName>, actorId, kami });
  }
}
