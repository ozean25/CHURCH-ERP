export default function WorkspaceLoading() {
  return (
    <main aria-label="Loading workspace preview" aria-busy="true" className="workspace-content workspace-loading-state">
      <div className="workspace-loading-bar workspace-loading-bar-short" />
      <div className="workspace-loading-bar workspace-loading-bar-title" />
      <div className="workspace-loading-bar workspace-loading-bar-description" />
      <div className="workspace-loading-cards">{[1, 2, 3, 4].map((item) => <span key={item} />)}</div>
      <div className="workspace-loading-panel" />
    </main>
  );
}
