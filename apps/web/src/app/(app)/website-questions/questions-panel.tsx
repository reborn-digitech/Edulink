"use client";

import type { ComponentProps } from "react";
import { EnquiriesSection } from "../admin/website/editor/enquiries-section";
import { useWhen } from "../admin/website/editor/when";

/** The website editor's own list of questions, on a page of its own. */
export function QuestionsPanel({ inbox, timeZone }: { inbox: ComponentProps<typeof EnquiriesSection>["inbox"]; timeZone: string }) {
  return <EnquiriesSection inbox={inbox} when={useWhen(timeZone)} />;
}
