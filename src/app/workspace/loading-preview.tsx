function Rows({ count = 4 }: { count?: number }) {
  return (
    <div className="sk-list">
      {Array.from({ length: count }, (_, i) => (
        <div key={i}>
          <i />
          <i />
          <i />
        </div>
      ))}
    </div>
  );
}
function Fields() {
  return (
    <div className="sk-fields">
      <i />
      <i />
      <i />
      <i />
      <i />
    </div>
  );
}
function Chart() {
  return (
    <div className="sk-plot">
      {[40, 55, 32, 65, 56, 75, 46, 68, 82, 57, 76, 92].map((height, i) => (
        <i key={i} style={{ height: height + "%" }} />
      ))}
    </div>
  );
}
function Metrics() {
  return (
    <div className="sk-metrics">
      {[1, 2].map((i) => (
        <div key={i}>
          <i />
          <i />
          <i />
        </div>
      ))}
    </div>
  );
}
function Layout({ path }: { path: string }) {
  switch (path) {
    case "/goals":
      return (
        <>
          <div className="sk-panel sk-horizon">
            <i />
            <Metrics />
          </div>
          <div className="goal-layout">
            <div className="sk-panel">
              <i />
              <div className="sk-focus">
                <i className="sk-ring" />
                <i />
              </div>
              <Metrics />
            </div>
            <div className="sk-panel">
              <i />
              <Fields />
              <i className="sk-action" />
            </div>
          </div>
        </>
      );
    case "/transactions":
      return (
        <>
          <div className="sk-tools">
            <i />
            <i />
            <i />
          </div>
          <div className="sk-panel">
            <div className="sk-filter">
              <i />
              <i />
            </div>
            <Rows count={6} />
          </div>
        </>
      );
    case "/imports":
      return (
        <>
          <div className="sk-panel">
            <i />
            <div className="sk-drop">
              <i />
              <i />
            </div>
            <div className="sk-filter">
              <i />
              <i />
            </div>
            <i className="sk-action" />
          </div>
          <Rows count={2} />
        </>
      );
    case "/jarvis":
      return (
        <div className="sk-chat">
          <div className="sk-panel">
            <i />
            <Rows />
          </div>
          <div className="sk-panel">
            <i />
            <i />
            <i />
            <div className="sk-filter">
              <i />
              <i />
            </div>
          </div>
        </div>
      );
    case "/portfolio":
      return (
        <>
          <div className="sk-panel">
            <div className="sk-metrics sk-allocation">
              <div>
                <i />
                <i />
                <i />
              </div>
              <i className="sk-ring" />
            </div>
            <Rows count={2} />
          </div>
          <div className="sk-tools">
            <i />
            <i />
          </div>
        </>
      );
    case "/protection":
      return (
        <div className="sk-panel">
          <div className="sk-tools">
            <i />
            <i />
          </div>
          <Rows count={3} />
        </div>
      );
    case "/documents":
      return (
        <div className="sk-panel">
          <i />
          <div className="sk-drop">
            <i />
            <i />
          </div>
          <Rows count={2} />
        </div>
      );
    case "/accounts":
    case "/settings":
      return (
        <>
          <div className="sk-panel">
            <i />
            <Fields />
            <i className="sk-action" />
          </div>
          <Rows />
        </>
      );
    case "/plan":
      return (
        <>
          <div className="sk-tools">
            <i />
            <i />
            <i />
          </div>
          <div className="sk-panel">
            <Metrics />
            <Fields />
          </div>
        </>
      );
    case "chart":
      return <Chart />;
    case "list":
      return <Rows count={2} />;
    case "editor":
      return (
        <div className="sk-panel">
          <i />
          <Fields />
        </div>
      );
    default:
      return (
        <>
          <div className="sk-panel">
            <Metrics />
          </div>
          <div className="sk-tools">
            <i />
            <i />
            <i />
          </div>
          <div className="sk-panel">
            <i />
            <Chart />
          </div>
          <Rows count={2} />
        </>
      );
  }
}

export function LoadingPreview({ path, heading = false }: { path: string; heading?: boolean }) {
  return (
    <div role="status" aria-busy="true" className="load-preview" data-preview={path}>
      <span className="sr-only">Loading section…</span>
      <div aria-hidden="true" className="sk-content">
        {heading && <i className="sk-title" />}
        <Layout path={path} />
      </div>
    </div>
  );
}
