import { Mail, MapPin, Phone } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getSession } from "@/lib/session";
import { formatPhone } from "@/lib/validation";

interface Office {
  id: string;
  name: string;
  country: string;
  address: string;
  email: string | null;
  phones: string[];
  is_primary: boolean;
}

export default async function ContactPage() {
  const { supabase } = await getSession();
  const { data, error } = await supabase
    .from("organisation_offices")
    .select("id, name, country, address, email, phones, is_primary")
    .order("sort_order");
  if (error) return <p className="text-sm text-destructive">Could not load contact details: {error.message}</p>;
  const offices = (data ?? []) as Office[];

  return (
    <>
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Contact Nirmaan</h1>
        <p className="text-sm text-muted-foreground">Reach the Nirmaan Organization team in India or the USA.</p>
      </div>
      <section className="grid gap-4 md:grid-cols-2">
        {offices.map((o) => (
          <Card key={o.id}>
            <CardHeader>
              <CardTitle>{o.name}</CardTitle>
              <CardDescription>{o.is_primary ? `${o.country} · headquarters` : o.country}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <p className="flex items-start gap-2">
                <MapPin className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
                <span>{o.address}</span>
              </p>
              {o.email && (
                <p className="flex items-center gap-2">
                  <Mail className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                  <a href={`mailto:${o.email}`} className="font-medium text-primary hover:underline">
                    {o.email}
                  </a>
                </p>
              )}
              {o.phones.map((p) => (
                <p key={p} className="flex items-center gap-2">
                  <Phone className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                  <a href={`tel:${p}`} className="hover:underline">
                    {formatPhone(p)}
                  </a>
                </p>
              ))}
            </CardContent>
          </Card>
        ))}
      </section>
    </>
  );
}
