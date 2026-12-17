import { env } from "@kami/core";
import pino from "pino";

export const logger = pino({
  level: env.logLevel,
  transport: process.stdout.isTTY ? { target: "pino-pretty", options: { colorize: true, translateTime: "SYS:HH:MM:ss" } } : undefined,
});

export type Logger = typeof logger;
