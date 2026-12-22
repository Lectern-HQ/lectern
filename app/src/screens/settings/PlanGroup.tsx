import { useState } from "react";

import type { LicenceView, PlanView } from "../../api/tauri";
import { Button } from "../../components/Button";
import { Dialog } from "../../components/Dialog";
import { BadNote, SettingGroup, SettingRow } from "../../components/SettingRow";
import { TryAgain } from "../../components/TryAgain";
import { useFocusOnAccess } from "../../hooks/useFocusOnAccess";
import type { Licence } from "../../hooks/useLicence";
import { freeNote, planLine } from "../../job/licence";
import { APP_NAME } from "../../job/messages";
import { planName } from "../../job/plans";
import { YourComputers } from "./YourComputers";

/** Props of {@link PlanGroup}. */
interface Props {
  /** The licence and its calls. */
  licence: Licence;
  /** Shows the Plans page. */
  onSeePlans: () => void;
  /** Shows the Plans page at its key field. */
  onAddKey: () => void;
  /** Whether Settings opened to show this group. */
  arrive: boolean;
}

/** The free lectures or the plan, the key, and the computers an active key is on. The title takes
 *  the focus when the button that had it goes. */
export function PlanGroup({ licence, onSeePlans, onAddKey, arrive }: Props) {
  const { licence: view, remove } = licence;
  const title = useFocusOnAccess<HTMLHeadingElement>(view?.keychainUnreadable);
  const onRemove = async () => {
    const refused = await remove();
    if (refused === undefined) title.current?.focus();
    return refused;
  };
  return (
    <SettingGroup title="Plan" titleRef={title} arrive={arrive}>
      {view === null && (
        <SettingRow label="Licence" note={`${APP_NAME} could not read your licence.`}>
          <TryAgain onClick={licence.refresh} busy={licence.refreshing} />
        </SettingRow>
      )}
      {view && <PlanRow view={view} licence={licence} onSeePlans={onSeePlans} />}
      {view && <KeyRow plan={view.plan} onAddKey={onAddKey} onRemove={onRemove} />}
      {view?.plan && !view.plan.ended && <YourComputers key={`${view.plan.email} ${view.plan.expires}`} />}
    </SettingGroup>
  );
}

/** The active plan with Manage, or else where the free lectures stand with See plans, or Try
 *  again while they cannot be counted. */
function PlanRow({ view, licence, onSeePlans }: Omit<Props, "onAddKey" | "arrive"> & { view: LicenceView }) {
  const { plan } = view;
  if (plan && !plan.ended) {
    return (
      <SettingRow label={planName(plan.plan)} note={planLine(view, plan, licence.renewing)}>
        <Button onClick={() => licence.open("manage")}>Manage</Button>
      </SettingRow>
    );
  }
  return (
    <SettingRow
      label={plan ? `${planName(plan.plan)} plan ended` : "Free lectures"}
      note={plan ? planLine(view, plan, licence.renewing) : freeNote(view)}
    >
      {view.keychainUnreadable ? (
        <TryAgain onClick={licence.refresh} busy={licence.refreshing} />
      ) : (
        <Button tone="primary" onClick={onSeePlans}>
          See plans
        </Button>
      )}
    </SettingRow>
  );
}

/** Props of {@link KeyRow}. */
interface KeyRowProps {
  /** The saved key's plan, or null without a key. */
  plan: PlanView | null;
  /** Goes to the key field. */
  onAddKey: () => void;
  /** Has Rust remove the key, after the user confirmed. Resolves to Rust's reason if it could not. */
  onRemove: () => Promise<string | undefined>;
}

/** The licence key: adding one, whom the saved one was bought with (never the key itself), and
 *  removing it, which asks first and says why if it could not. */
function KeyRow({ plan, onAddKey, onRemove }: KeyRowProps) {
  const [asking, setAsking] = useState(false);
  const [refused, setRefused] = useState<string>();
  if (!plan) {
    return (
      <SettingRow label="Licence key" note="Already bought? Paste the key you got after paying.">
        <Button onClick={onAddKey}>Add licence key</Button>
      </SettingRow>
    );
  }
  const confirm = () => {
    setAsking(false);
    setRefused(undefined);
    void onRemove().then(setRefused);
  };
  const note = (
    <>
      Bought with {plan.email}
      {refused && (
        <>
          <br />
          <BadNote>Could not remove the key: {refused}</BadNote>
        </>
      )}
    </>
  );
  return (
    <SettingRow label="Licence key" note={note}>
      <div className="actions setting-actions">
        {plan.ended && <Button onClick={onAddKey}>Add a new key</Button>}
        <Button tone={plan.ended ? "quiet" : "outline"} onClick={() => setAsking(true)}>
          Remove key
        </Button>
      </div>
      {asking && (
        <Dialog
          title="Remove this key?"
          actions={[
            { label: "Keep key", onClick: () => setAsking(false) },
            { label: "Remove key", tone: "danger", onClick: confirm },
          ]}
          onClose={() => setAsking(false)}
        >
          {`${APP_NAME} goes back to the free lectures, and your key can be used on another computer. Your transcripts stay. You can add the key again later.`}
        </Dialog>
      )}
    </SettingRow>
  );
}
