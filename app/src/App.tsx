import { useEffect } from "react";

import { useAppInfo } from "./useAppInfo";

export function App() {
  const info = useAppInfo();

  useEffect(() => {
    if (info) document.title = info.name;
  }, [info]);

  return (
    <main className="welcome">
      <h1 className="display">{info?.name}</h1>
      <p className="lead">
        Turn a recorded lecture into a clean transcript. Everything stays on your computer.
      </p>
      <p className="caption">
        {info === null ? "Preview outside the app" : info ? `Version ${info.version}` : ""}
      </p>
    </main>
  );
}
