export const PASSWORD_RULE = "At least 8 characters, with a letter and a number.";
export const passwordOk = (pw: string) => pw.length >= 8 && pw.length <= 128 && /[a-z]/i.test(pw) && /\d/.test(pw);
