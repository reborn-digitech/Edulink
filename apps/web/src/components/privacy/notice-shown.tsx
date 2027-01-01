"use client";

import { useEffect, useRef } from "react";
import { noticeShownAction } from "@/app/account/privacy/actions";

/** Tells the college once that this version stood on the person's screen, in the language it was drawn in. Written from the screen and not while the page is made, as a page can be fetched and never looked at. */
export function NoticeShown({ version, language }: { version: string; language: string }) {
  const said = useRef(false);
  useEffect(() => {
    if (said.current) return;
    said.current = true;
    // Not said, it is asked for again the next time the page is opened.
    noticeShownAction(version, language).catch(() => undefined);
  }, [version, language]);
  return null;
}
