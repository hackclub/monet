"use client";
import { Button, Input, InputArea, Select } from "@cloudflare/kumo";
import { PlusIcon } from "@phosphor-icons/react";
import { useState } from "react";

import { Anchor } from "~/components/anchor";
import { ActionDialog, type DialogControl } from "~/components/action-dialog";
import {
  Card,
  Flag,
  Heading,
  Nothing,
  Page,
  PageHeader,
  PageTabs,
  Rows,
  RowText,
} from "~/components/page";
import { useChange } from "~/components/use-change";
import { ConnectApp } from "~/components/connect-app";
import { copy } from "~/lib/copy";
import type { McpRequestsData, McpServersData } from "~/server/views/pages";
import { api } from "~/trpc/react";

const text = copy.mcpPage;

export function McpServersView({ data, address }: { data: McpServersData; address: string }) {
  const [state, setState] = useState({ open: false, count: 0 });
  return (
    <Page>
      <PageHeader
        title={copy.pages.mcpServers.title}
        detail={copy.pages.mcpServers.detail}
        action={
          <Button
            variant="primary"
            icon={PlusIcon}
            onClick={() => setState(({ count }) => ({ open: true, count: count + 1 }))}
          >
            {text.request}
          </Button>
        }
      />
      <RequestDialog
        key={state.count}
        open={state.open}
        onClose={() => setState((old) => ({ ...old, open: false }))}
      />
      <PageTabs
        title={text.section}
        tabs={[
          {
            value: "servers",
            label: text.tabs.servers,
            content: (
              <div className="grid gap-8">
                <Rows items={data.servers} itemKey={(s) => s.id} empty={text.noServers}>
                  {(server) => (
                    <RowText title={server.name}>
                      <span>{server.dataAccess}</span>
                      <span>{text.keptBy(server.owner)}</span>
                    </RowText>
                  )}
                </Rows>
                <Rows title={text.yours} items={data.mine} itemKey={(r) => r.id}>
                  {(request) => (
                    <RowText title={request.name}>
                      <span>{text.asked(request.asked)}</span>
                      <Flag tone={request.status === "declined" ? "danger" : "warning"}>
                        {text.status[request.status]}
                      </Flag>
                    </RowText>
                  )}
                </Rows>
              </div>
            ),
          },
          {
            value: "connect",
            label: text.tabs.connect,
            content: <ConnectApp address={address} apps={data.apps} />,
          },
        ]}
      />
    </Page>
  );
}

type Auth = keyof typeof text.form.auths;
function RequestDialog(control: DialogControl) {
  const [values, setValues] = useState({
    name: "",
    url: "",
    owner: "",
    repoUrl: "",
    dataAccess: "",
  });
  const [auth, setAuth] = useState<Auth>("oauth");
  const change = useChange();
  const send = api.mcp.request.useMutation(change(text.form.done, control.onClose));
  const field = (name: keyof typeof values) => ({
    value: values[name],
    onChange: (e: { target: { value: string } }) =>
      setValues((old) => ({ ...old, [name]: e.target.value })),
  });
  const link = { type: "url", pattern: "https://.+", placeholder: "https://" };
  return (
    <ActionDialog
      {...control}
      title={text.form.title}
      description={text.form.description}
      submit={text.form.submit}
      pending={send.isPending}
      onSubmit={() => send.mutate({ ...values, repoUrl: values.repoUrl || undefined, auth })}
    >
      <Input label={text.form.name} required maxLength={80} {...field("name")} />
      <Input label={text.form.url} required maxLength={500} {...link} {...field("url")} />
      <Input label={text.form.owner} required maxLength={120} {...field("owner")} />
      <Select
        label={text.form.auth}
        value={auth}
        onValueChange={(value) => setAuth((value as Auth | null) ?? "oauth")}
        items={text.form.auths}
      />
      <Input
        label={text.form.repo}
        required={false}
        maxLength={500}
        {...link}
        {...field("repoUrl")}
      />
      <InputArea label={text.form.data} required maxLength={1000} {...field("dataAccess")} />
    </ActionDialog>
  );
}

export function McpRequestsView({ data }: { data: McpRequestsData }) {
  const change = useChange();
  const answer = api.mcp.answer.useMutation(
    change(({ status }) => (status === "approved" ? text.approved : text.status.declined)),
  );
  const nothing = data.waiting.length === 0 && data.answered.length === 0;
  return (
    <Page>
      <PageHeader
        title={copy.pages.mcpRequests.title}
        detail={data.canApprove ? undefined : text.ownersOnly}
      />
      {nothing && <Nothing {...text.noRequests} />}
      {data.waiting.length > 0 && (
        <section className="grid grid-cols-[minmax(0,1fr)] gap-3">
          <Heading>{text.waiting}</Heading>
          {data.waiting.map((request) => (
            <Card key={request.id} className="grid grid-cols-[minmax(0,1fr)] gap-4 p-4 sm:p-6">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <Anchor kind="mcp" />
                <h3 className="min-w-0 flex-1 truncate text-lg font-semibold">{request.name}</h3>
                {request.duplicateOf && <Flag>{text.duplicate(request.duplicateOf)}</Flag>}
              </div>
              <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-[10rem_minmax(0,1fr)]">
                <Fact name={text.form.url}>{request.url}</Fact>
                <Fact name={text.form.owner}>{request.owner}</Fact>
                <Fact name={text.form.auth}>{text.form.auths[request.auth]}</Fact>
                {request.repoUrl && <Fact name={text.form.repo}>{request.repoUrl}</Fact>}
                <Fact name={text.form.data}>{request.dataAccess}</Fact>
              </dl>
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-kumo-line pt-4">
                <p className="text-kumo-subtle">{text.by(request.requester, request.asked)}</p>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={answer.isPending}
                    onClick={() => answer.mutate({ requestId: request.id, accept: false })}
                  >
                    {copy.answer.decline}
                  </Button>
                  {data.canApprove && (
                    <Button
                      size="sm"
                      disabled={answer.isPending}
                      onClick={() => answer.mutate({ requestId: request.id, accept: true })}
                    >
                      {text.approve}
                    </Button>
                  )}
                </div>
              </div>
            </Card>
          ))}
        </section>
      )}
      <Rows title={text.answered} items={data.answered} itemKey={(r) => r.id}>
        {(request) => (
          <RowText title={request.name}>
            {text.reviewedBy(text.status[request.status], request.reviewer ?? "")}
          </RowText>
        )}
      </Rows>
    </Page>
  );
}

const Fact = ({ name, children }: { name: string; children: React.ReactNode }) => (
  <div className="contents">
    <dt className="text-kumo-subtle max-sm:-mb-2">{name}</dt>
    <dd className="break-words">{children}</dd>
  </div>
);
