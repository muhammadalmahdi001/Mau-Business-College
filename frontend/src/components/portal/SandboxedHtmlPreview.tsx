const PREVIEW_POLICY =
  "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; img-src data: blob:; style-src 'unsafe-inline'\">";

export default function SandboxedHtmlPreview({
  html,
  title,
  className,
}: {
  html: string;
  title: string;
  className: string;
}) {
  return (
    <iframe
      className={className}
      title={title}
      sandbox=""
      referrerPolicy="no-referrer"
      srcDoc={`<!doctype html>${PREVIEW_POLICY}${html}`}
    />
  );
}
