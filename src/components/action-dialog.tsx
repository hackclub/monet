"use client";
import { LayerDialog } from "@cloudflare/kumo";
import { useId } from "react";

import { copy } from "~/lib/copy";

export type DialogControl = { open: boolean; onClose: () => void };

/** A form in a dialog. It cannot be closed while its change is being saved. */
export function ActionDialog({
  open,
  onClose,
  title,
  description,
  submit,
  danger,
  disabled,
  pending,
  onSubmit,
  children,
}: DialogControl & {
  title: string;
  description: string;
  submit: string;
  danger?: boolean;
  disabled?: boolean;
  pending: boolean;
  onSubmit: () => void;
  children?: React.ReactNode;
}) {
  const form = useId();
  return (
    <LayerDialog.Root
      open={open}
      dismissDisabled={pending}
      onOpenChange={(next) => !next && onClose()}
    >
      <LayerDialog.Content closeLabel={copy.dialog.close}>
        <LayerDialog.Title>{title}</LayerDialog.Title>
        <LayerDialog.Description>{description}</LayerDialog.Description>
        <LayerDialog.Body>
          <form
            id={form}
            className="grid gap-5"
            onSubmit={(event) => {
              event.preventDefault();
              // React passes this on from a dialog to the form it was opened from.
              event.stopPropagation();
              if (!disabled && !pending) onSubmit();
            }}
          >
            {children}
          </form>
        </LayerDialog.Body>
        <LayerDialog.Actions dismissLabel={copy.dialog.cancel}>
          <LayerDialog.Action
            type="submit"
            form={form}
            variant={danger ? "destructive" : "primary"}
            disabled={disabled}
            loading={pending}
          >
            {submit}
          </LayerDialog.Action>
        </LayerDialog.Actions>
      </LayerDialog.Content>
    </LayerDialog.Root>
  );
}
