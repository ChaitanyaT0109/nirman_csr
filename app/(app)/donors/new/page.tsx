import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { DonorForm } from "@/components/donor-form";
import { getSession } from "@/lib/session";

export default async function NewDonorPage() {
  const { ctx } = await getSession();
  if (!ctx.isAdmin && !ctx.isPartnerships) redirect("/donors");

  return (
    <>
      <Link href="/donors" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> Donors
      </Link>
      <Card className="max-w-3xl">
        <CardHeader>
          <CardTitle>Register a donor</CardTitle>
          <CardDescription>
            Add the organisation once; link it to one or more projects with a committed amount from the project&apos;s edit page.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <DonorForm />
        </CardContent>
      </Card>
    </>
  );
}
