import type { ReactNode } from "react";

import { Icon, type IconName } from "./Icons";

interface Props {
  tone: "warn" | "info";
  icon: IconName;
  title: string;
  children: ReactNode;
}

/** A message in the page, with an icon and a word so it never relies on color alone. */
export function Banner({ tone, icon, title, children }: Props) {
  return (
    <div className={tone === "warn" ? "banner banner-warn" : "banner"} role={tone === "warn" ? "alert" : "status"}>
      <Icon name={icon} />
      <div>
        <div className="banner-title">{title}</div>
        <div className="banner-body">{children}</div>
      </div>
    </div>
  );
}
