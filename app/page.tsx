import { redirect } from "next/navigation";
import { getSession, landingPath } from "@/lib/session";

/** Role-specific landing: Ops → My work, donors → their editions, staff → dashboard. */
export default async function Home() {
  const { ctx } = await getSession();
  redirect(landingPath(ctx));
}
