"use client";
import { Banner, Button } from "@cloudflare/kumo";
import { DownloadSimpleIcon, WarningIcon } from "@phosphor-icons/react";
import { useState } from "react";

import { ActionDialog, type DialogControl } from "~/components/action-dialog";
import { FilePicker } from "~/components/file-picker";
import { explain, useChange } from "~/components/use-change";
import { copy } from "~/lib/copy";
import { api } from "~/trpc/react";

const text = copy.teamsFile;

function download(name: string, csv: string) {
  // The mark at the start makes Excel read names with accents correctly.
  const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

export function ImportTeams() {
  const [state, setState] = useState({ open: false, count: 0 });
  return (
    <>
      <Button onClick={() => setState(({ count }) => ({ open: true, count: count + 1 }))}>
        {text.button}
      </Button>
      <TeamsDialog
        key={state.count}
        open={state.open}
        onClose={() => setState((old) => ({ ...old, open: false }))}
      />
    </>
  );
}

function TeamsDialog(control: DialogControl) {
  const [file, setFile] = useState<{ name: string; csv: string } | null>(null);
  const change = useChange();
  const { onError } = change("");
  const list = api.admin.teamsFile.useMutation({
    onSuccess: ({ csv }) => download("teams.csv", csv),
    onError,
  });
  const check = api.admin.checkTeams.useMutation();
  const save = api.admin.importTeams.useMutation(change(text.done, control.onClose));
  const found = check.data;

  async function pick(chosen: File) {
    const next = { name: chosen.name, csv: await chosen.text() };
    setFile(next);
    check.mutate({ csv: next.csv });
  }

  return (
    <ActionDialog
      {...control}
      title={text.title}
      description={text.description}
      submit={text.submit}
      pending={save.isPending}
      disabled={!file || !found || check.isPending || found.added + found.changed === 0}
      onSubmit={() => file && save.mutate({ csv: file.csv })}
    >
      <div className="flex flex-wrap items-center gap-3">
        <Button icon={DownloadSimpleIcon} loading={list.isPending} onClick={() => list.mutate()}>
          {text.download}
        </Button>
        <FilePicker
          label={file ? text.another : text.choose}
          file={file?.name}
          loading={check.isPending}
          onPick={pick}
        />
      </div>
      {check.error && (
        <Banner
          variant="error"
          icon={<WarningIcon weight="fill" />}
          title={text.refused}
          description={explain(check.error)}
        />
      )}
      {found && (
        <ul className="slide-up grid gap-1">
          {found.added > 0 && <li>{text.added(found.added)}</li>}
          {found.changed > 0 && <li>{text.changed(found.changed)}</li>}
          {found.teams > 0 && <li>{text.teams(found.teams)}</li>}
          {found.same > 0 && <li className="text-kumo-subtle">{text.same(found.same)}</li>}
          {found.blank > 0 && <li className="text-kumo-subtle">{text.blank(found.blank)}</li>}
          <Skipped why={text.noSeat} emails={found.noSeat} />
          <Skipped why={text.noSponsor} emails={found.noSponsor} />
        </ul>
      )}
    </ActionDialog>
  );
}

const Skipped = ({ why, emails }: { why: string; emails: string[] }) =>
  emails.length > 0 && (
    <li className="mt-2">
      <p>{why}</p>
      <p className="max-h-32 overflow-y-auto wrap-anywhere text-kumo-subtle">{emails.join(", ")}</p>
    </li>
  );
