export type FieldType =
  | "boolean"
  | "number"
  | "string"
  | "text"
  | "color"
  | "duration"
  | "select"
  | "channel"
  | "channels"
  | "role"
  | "roles"
  | "strings"
  | "numbers"
  | "json";

export type ChannelKind = "text" | "voice" | "category" | "forum" | "announcement" | "stage";

export interface FieldDescriptor {
  path: string;
  label: string;
  type: FieldType;
  help?: string;
  options?: { value: string; label: string }[];
  channelKinds?: ChannelKind[];
  min?: number;
  max?: number;
  placeholder?: string;
}

export interface SectionDescriptor {
  id: string;
  title: string;
  description: string;
  group: "général" | "sécurité" | "modération" | "communauté";
  fields: FieldDescriptor[];
}
