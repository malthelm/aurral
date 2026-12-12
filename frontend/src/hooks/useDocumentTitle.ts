import { useEffect } from "react";

import { APP_NAME } from "../appBrand";

let pageTitle = "";
let nowPlayingTitle = "";

function applyTitle() {
  document.title = nowPlayingTitle || (pageTitle ? `${pageTitle} - ${APP_NAME}` : APP_NAME);
}

export function useDocumentTitle(title: string | null | undefined) {
  useEffect(() => {
    pageTitle = title?.trim() || "";
    applyTitle();
    return () => {
      pageTitle = "";
      applyTitle();
    };
  }, [title]);
}

export function useNowPlayingTitle(title: string | null | undefined) {
  useEffect(() => {
    nowPlayingTitle = title?.trim() || "";
    applyTitle();
    return () => {
      nowPlayingTitle = "";
      applyTitle();
    };
  }, [title]);
}
