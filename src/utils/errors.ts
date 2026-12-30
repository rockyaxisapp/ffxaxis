/**
 * Turns Firebase failures into short, friendly messages that are safe to show
 * in the UI (no internal codes, no user-enumeration leaks).
 */
export function friendlyAuthError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code: unknown }).code)
      : '';

  switch (code) {
    case 'invalid_credentials':
      return 'Incorrect email or password.';
    case 'email_in_use':
      return 'An account with this email already exists. Try signing in instead.';
    case 'weak_password':
      return 'Password is too weak. Use at least 8 characters with letters and numbers.';
    case 'invalid_email':
      return 'That email address looks invalid.';
    case 'account_disabled':
      return 'This account has been disabled. Contact support for help.';
    case 'session_revoked':
    case 'auth_required':
      return 'Your session has expired. Please sign in again.';
    case 'too_many_requests':
    case 'rate_limited':
      return 'Too many attempts. Please wait a moment and try again.';
    case 'auth_unavailable':
      return 'Login is temporarily unavailable on the server. Please try again shortly.';
    case 'service_busy':
      return 'The server is busy right now. Please try again shortly.';
    case 'network_error':
      return 'No internet connection. Check your network and retry.';
    case 'invalid_token':
      return 'Your session is invalid. Please sign in again.';
    case 'auth/invalid-email':
      return 'That email address looks invalid.';
    case 'auth/user-disabled':
      return 'This account has been disabled. Contact support for help.';
    case 'auth/user-not-found':
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return 'Incorrect email or password.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Try signing in instead.';
    case 'auth/weak-password':
      return 'Password is too weak. Use at least 8 characters with letters and numbers.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a moment and try again.';
    case 'auth/network-request-failed':
      return 'No internet connection. Check your network and retry.';
    case 'auth/missing-email':
      return 'Enter your email address first.';
    case 'auth/invalid-action-code':
    case 'auth/expired-action-code':
      return 'This password reset link has expired. Request a new one.';
    case 'permission-denied':
      return 'You do not have permission to perform this action.';
    case 'unavailable':
      return 'Service temporarily unavailable. Please try again.';
    case 'internal_error':
      return 'The server is busy right now. Please try again in a moment.';
    default:
      if (typeof err === 'object' && err !== null && 'message' in err) {
        const msg = String((err as { message: unknown }).message ?? '');
        if (/RESOURCE_EXHAUSTED|quota/i.test(msg)) {
          return 'Server is busy right now. Please try again shortly.';
        }
        if (err instanceof Error && msg && !/^Firebase|^\[/.test(msg)) {
          return msg;
        }
      }
      return 'Something went wrong. Please try again.';
  }
}
