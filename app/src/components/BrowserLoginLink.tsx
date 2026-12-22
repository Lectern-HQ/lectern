/** The small way out under a login's buttons: Settings, where a browser's login is turned on and
 *  the browser is picked. Its words are the `children`. */
export function BrowserLoginLink({ onClick, children }: { onClick: () => void; children: string }) {
  return (
    <p className="step-other">
      <button className="lnk" type="button" onClick={onClick}>
        {children}
      </button>
    </p>
  );
}
