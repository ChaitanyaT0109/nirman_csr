"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import imageCompression from "browser-image-compression";
import { toast } from "sonner";
import { ImageUp, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/client";
import { setDonorLogo } from "@/app/(app)/donors/actions";

type Kind = "image/png" | "image/jpeg" | "image/webp";

/** Checks the file's first bytes, not its name: only real PNG, JPG or WebP images get through. */
async function sniff(file: File): Promise<Kind | null> {
  const b = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const ascii = (a: number, z: number) => String.fromCharCode(...b.slice(a, z));
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x89 && ascii(1, 4) === "PNG") return "image/png";
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  return null;
}

export function DonorLogo({ donorId, donorName, logoUrl, canEdit }: { donorId: string; donorName: string; logoUrl: string | null; canEdit: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const [busy, start] = useTransition();
  const [preview, setPreview] = useState(logoUrl);

  function pick(file: File | undefined) {
    if (!file) return;
    start(async () => {
      const kind = await sniff(file);
      if (!kind) return void toast.error("Use a PNG, JPG or WebP image.");
      let blob: Blob = file;
      if (file.size > 400_000) {
        blob = await imageCompression(file, { maxSizeMB: 0.4, maxWidthOrHeight: 800, useWebWorker: true, fileType: kind });
      }
      if (blob.size > 512_000) return void toast.error("The logo is still over 500 KB. Try a smaller image.");
      const ext = kind === "image/png" ? "png" : kind === "image/webp" ? "webp" : "jpg";
      const path = `${donorId}/${crypto.randomUUID()}.${ext}`;
      const supabase = createClient();
      const { error } = await supabase.storage.from("donor-logos").upload(path, blob, { contentType: kind, upsert: false });
      if (error) {
        return void toast.error(/bucket/i.test(error.message) ? "Logos need database update 006 first." : "The upload failed. Try again.");
      }
      const r = await setDonorLogo(donorId, path);
      if (!r.ok) {
        await supabase.storage.from("donor-logos").remove([path]);
        return void toast.error(r.message);
      }
      setPreview(supabase.storage.from("donor-logos").getPublicUrl(path).data.publicUrl);
      toast.success(r.message);
      router.refresh();
    });
  }

  function clear() {
    start(async () => {
      const r = await setDonorLogo(donorId, null);
      if (r.ok) {
        setPreview(null);
        toast.success(r.message);
        router.refresh();
      } else toast.error(r.message);
    });
  }

  if (!preview && !canEdit) return null;
  return (
    <div className="flex items-center gap-2">
      {preview ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={preview} alt={`${donorName} logo`} className="h-10 w-auto max-w-[160px] rounded border bg-white object-contain p-1" />
      ) : null}
      {canEdit && (
        <>
          <input
            ref={input}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="sr-only"
            aria-label={`Upload a logo for ${donorName}`}
            onChange={(e) => pick(e.target.files?.[0])}
          />
          <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => input.current?.click()}>
            <ImageUp aria-hidden /> {busy ? "Saving…" : preview ? "Change logo" : "Add logo"}
          </Button>
          {preview && (
            <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={clear} aria-label="Remove logo">
              <Trash2 aria-hidden />
            </Button>
          )}
        </>
      )}
    </div>
  );
}
