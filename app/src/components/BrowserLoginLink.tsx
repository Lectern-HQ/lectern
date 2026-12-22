/** The small way out where the login window does not work: Settings, where a browser's login is
 *  turned on. */
export function BrowserLoginLink({ onClick }: { onClick: () => void }) {
  return (
    <p className="step-other">
      <button className="lnk" type="button" onClick={onClick}>
        The window does not work? Use a browser's login
      </button>
    </p>
  );
}
