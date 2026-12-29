// The rules of the API (auth/dto).
export const PASSWORD_HINT = 'Between 12 and 128 characters.';

export function passwordError(password: string): string | false {
  return (password.length < 12 || password.length > 128) && 'Use between 12 and 128 characters.';
}

export function emailError(email: string): string | false {
  return !/^\S+@\S+\.\S+$/.test(email) && 'Enter an email address, such as name@example.com.';
}
