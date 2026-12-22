import { AppShell } from "../components/AppShell";
import type { AppState } from "../hooks/useApp";
import { SettingsScreen } from "./SettingsScreen";

/** The Settings page, with Rust's settings and the calls that change them. */
export function SettingsArea({ app }: { app: AppState }) {
  const { choice, choose, settings, updates, licence, views, models } = app;
  return (
    <AppShell back={{ label: views.backLabel, onBack: views.back }}>
      <SettingsScreen
        choice={choice ?? null}
        onChooseBrowser={(id) => void choose(id)}
        general={settings.general ?? null}
        onChooseLanguage={(code) => void settings.chooseLanguage(code)}
        onChooseFolder={settings.chooseOutputFolder}
        onKeepMedia={(keep) => void settings.chooseKeepMedia(keep)}
        updates={updates}
        licence={licence}
        onSeePlans={views.openPlans}
        onReadPrivacy={views.openPrivacy}
        modelBytes={models.status?.totalBytes}
        tab={views.settingsTab}
        onTab={views.showSettingsTab}
      />
    </AppShell>
  );
}
