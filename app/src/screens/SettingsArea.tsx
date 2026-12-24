import { AppShell } from "../components/AppShell";
import type { AppState } from "../hooks/useApp";
import { transcribing } from "../hooks/useQueue";
import { AppGroup } from "./settings/AppGroup";
import { LecturesGroup } from "./settings/LecturesGroup";
import { LoginsGroup } from "./settings/LoginsGroup";
import { PlanGroup } from "./settings/PlanGroup";

/** The Settings page, in one column. It shows what Rust sends and sends every change to Rust. */
export function SettingsArea({ app }: { app: AppState }) {
  const { lectures, settings, updates, licence, views, models } = app;
  return (
    <AppShell back={{ label: views.backLabel, onBack: views.back }}>
      <h1 className="page-title">Settings</h1>
      <LecturesGroup settings={settings} />
      <LoginsGroup arrive={views.settingsGroup === "logins"} />
      <PlanGroup
        licence={licence}
        onSeePlans={views.openPlans}
        onAddKey={views.openKeyEntry}
        arrive={views.settingsGroup === "plan"}
      />
      <AppGroup
        updates={updates}
        waits={transcribing(lectures)}
        modelBytes={models.status?.totalBytes}
        onReadPrivacy={views.openPrivacy}
        arrive={views.settingsGroup === "app"}
      />
      <p className="settings-end">Settings are saved on this computer only.</p>
    </AppShell>
  );
}
