import { requireSession } from "@/lib/session";

export default async function DashLayout({ children }: { children: React.ReactNode }) {
  await requireSession();
  return children;
}
