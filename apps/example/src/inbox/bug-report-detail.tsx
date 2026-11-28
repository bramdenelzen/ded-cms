"use client";

import { InboxField, InboxFields, type InboxDetailProps } from "@bramdenelzen/ded-cms/inbox";

/** Bug reports: the short fields as text, the stack trace as code. */
export function BugReportDetail({ entry, fields }: InboxDetailProps) {
  const stack = typeof entry.data.stack === "string" ? entry.data.stack : "";
  return (
    <InboxFields entry={entry} fields={fields.filter((f) => f.key !== "stack")}>
      <InboxField label="Stack trace">{stack ? <pre>{stack}</pre> : null}</InboxField>
    </InboxFields>
  );
}
