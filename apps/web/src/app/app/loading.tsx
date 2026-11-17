export default function WorkspaceLoading() {
  return (
    <main
      aria-busy="true"
      aria-label="Workspace"
      className="workspace-content workspace-loading-state"
    >
      <p className="visually-hidden" role="status">
        Loading workspace…
      </p>
      <div aria-hidden="true">
        <div className="workspace-loading-bar workspace-loading-bar-short" />
        <div className="workspace-loading-bar workspace-loading-bar-title" />
        <div className="workspace-loading-bar workspace-loading-bar-description" />
        <div className="workspace-loading-cards">
          {[1, 2, 3, 4].map((item) => <span key={item} />)}
        </div>
        <div className="workspace-loading-panel" />
      </div>
    </main>
  );
}
