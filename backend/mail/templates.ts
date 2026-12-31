const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function layout(title: string, body: string): string {
  return `<!doctype html>
<html>
  <body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; background:#f5f5f9; padding:24px; color:#1f1f2e;">
    <div style="max-width:560px; margin:0 auto; background:#fff; border:1px solid #e6e6ee; border-radius:10px; padding:28px;">
      <div style="display:inline-block; background:#2c2750; color:#fff; font-weight:700; padding:6px 10px; border-radius:6px; margin-bottom:16px;">ZO</div>
      <h2 style="margin:0 0 12px; font-size:20px;">${esc(title)}</h2>
      ${body}
      <p style="margin:24px 0 0; font-size:12px; color:#777;">ZOInvest HRMS · Automated notification</p>
    </div>
  </body>
</html>`;
}

export function otpEmailTemplate(name: string, otp: string, ttlMinutes: number) {
  return {
    subject: "Your ZOInvest HRMS verification code",
    text: `Hi ${name}, your verification code is ${otp}. It expires in ${ttlMinutes} minutes.`,
    html: layout(
      "Verification code",
      `<p>Hi ${esc(name)},</p>
       <p>Use the code below to complete your request. It expires in <b>${ttlMinutes} minutes</b>.</p>
       <div style="font-size:28px; font-weight:700; letter-spacing:6px; padding:14px 18px; background:#f3f1fb; border-radius:8px; display:inline-block;">${esc(otp)}</div>
       <p style="color:#666; font-size:13px; margin-top:16px;">If you did not request this code, ignore this email.</p>`
    ),
  };
}

export function welcomeEmailTemplate(name: string, email: string, loginUrl: string) {
  return {
    subject: "Welcome to ZOInvest HRMS",
    text: `Hi ${name}, your HRMS account (${email}) is ready. Sign in at ${loginUrl}.`,
    html: layout(
      "Welcome to ZOInvest HRMS",
      `<p>Hi ${esc(name)},</p>
       <p>Your HRMS account is ready for <b>${esc(email)}</b>.</p>
       <p><a href="${esc(loginUrl)}" style="display:inline-block; background:#3b3470; color:#fff; text-decoration:none; padding:10px 18px; border-radius:6px;">Open HRMS</a></p>`
    ),
  };
}

export function notificationEmailTemplate(title: string, message: string) {
  return {
    subject: title,
    text: message,
    html: layout(title, `<p style="white-space:pre-line;">${esc(message)}</p>`),
  };
}
