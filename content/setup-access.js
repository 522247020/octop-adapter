// Octop 1.0.2 asks for database settings before it verifies the wizard password.
// The role comes from the authenticated LazyCat ingress.
if (ctx.request.method === "POST" &&
    (!ctx.safe_uid || ctx.headers.get("X-HC-User-Role") !== "ADMIN")) {
  ctx.response.send(403, "首次设置需要微服管理员权限。");
}
