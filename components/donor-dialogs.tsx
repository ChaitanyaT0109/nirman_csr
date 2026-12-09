"use client";

import { Pencil } from "lucide-react";
import { FormDialog } from "@/components/form-dialog";
import { DonorForm, type DonorFormValues } from "@/components/donor-form";

export function EditDonorDialog({ donor }: { donor: DonorFormValues }) {
  return (
    <FormDialog
      trigger={
        <>
          <Pencil aria-hidden /> Edit details
        </>
      }
      title={`Edit ${donor.name}`}
      description="Contact details are checked before saving: a valid email and a phone with its country code."
      wide
    >
      {(close) => <DonorForm initial={donor} onSaved={close} />}
    </FormDialog>
  );
}
