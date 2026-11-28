"use client";

import { InboxActions, InboxFields, ReplyButton, type InboxDetailProps } from "@bramdenelzen/ded-cms/inbox";

/** Contact form messages: a Reply button to the sender, then every field. */
export function ContactDetail({ entry, fields }: InboxDetailProps) {
  return (
    <>
      <InboxActions>
        <ReplyButton email={entry.data.email} subject="Re: your message" />
      </InboxActions>
      <InboxFields entry={entry} fields={fields} />
    </>
  );
}
