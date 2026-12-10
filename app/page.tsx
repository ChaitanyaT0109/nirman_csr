import { redirect } from "next/navigation";
import { getSession, landingPath } from "@/lib/session";

/** Role-specific landing: Ops go to My work, donors to their editions, staff to the dashboard. */
export default async function Home() {
  const { ctx } = await getSession();
  redirect(landingPath(ctx));
}
