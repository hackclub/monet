"use client";
import { Banner, Button } from "@cloudflare/kumo";
import { UploadSimpleIcon, WarningIcon } from "@phosphor-icons/react";
import { useState } from "react";

import { ActionDialog, type DialogControl } from "~/components/action-dialog";
import { FilePicker } from "~/components/file-picker";
import { explain, useChange } from "~/components/use-change";
import { copy } from "~/lib/copy";
import { formatDay } from "~/lib/format";
import { api } from "~/trpc/react";

const text = copy.memberList;

export function ImportList() {
  // Counting the openings gives each one an empty form, and still lets the dialog animate closed.
  const [state, setState] = useState({ open: false, count: 0 });
  return (
    <>
      <Button
        variant="primary"
        icon={UploadSimpleIcon}
        onClick={() => setState(({ count }) => ({ open: true, count: count + 1 }))}
      >
        {text.button}
      </Button>
      <ImportDialog
        key={state.count}
        open={state.open}
        onClose={() => setState((old) => ({ ...old, open: false }))}
      />
    </>
  );
}

function ImportDialog(control: DialogControl) {
  const [file, setFile] = useState<{ name: string; csv: string; savedAt: Date } | null>(null);
  const change = useChange();
  const check = api.admin.checkList.useMutation();
  const save = api.admin.importList.useMutation(change(text.done, control.onClose));
  const found = check.data;

  async function pick(chosen: File) {
    const next = {
      name: chosen.name,
      csv: await chosen.text(),
      // The day the browser wrote the file, which is when it was exported.
      savedAt: new Date(chosen.lastModified),
    };
    setFile(next);
    check.mutate({ csv: next.csv, savedAt: next.savedAt });
  }

  return (
    <ActionDialog
      {...control}
      title={text.title}
      description={text.description}
      submit={text.submit}
      pending={save.isPending}
      disabled={!file || !found || check.isPending}
      onSubmit={() => file && save.mutate({ csv: file.csv, savedAt: file.savedAt })}
    >
      <FilePicker
        label={file ? text.another : text.choose}
        file={file?.name}
        loading={check.isPending}
        onPick={pick}
      />
      {check.error && (
        <Banner
          variant="error"
          icon={<WarningIcon weight="fill" />}
          title={text.refused}
          description={explain(check.error)}
        />
      )}
      {found && (
        <div className="slide-up grid gap-3">
          <p>{text.people(found.people, found.standard, found.premium, found.none)}</p>
          <ul className="grid gap-1 text-kumo-subtle">
            <li>{text.saved(formatDay(found.savedOn))}</li>
            {found.verified > 0 && <li>{text.verified(found.verified)}</li>}
            {found.joined > 0 && <li>{text.joined(found.joined)}</li>}
            {found.reopened > 0 && <li>{text.reopened(found.reopened)}</li>}
            {found.unknown > 0 && <li>{text.unknown(found.unknown)}</li>}
          </ul>
        </div>
      )}
    </ActionDialog>
  );
}
