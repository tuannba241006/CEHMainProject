<?php

namespace App\Support;

enum SecurityEvent: string
{
    case LoginSucceeded = 'AUTH_LOGIN_SUCCESS';
    case LoginFailed = 'AUTH_LOGIN_FAILED';
    case LoginRateLimited = 'AUTH_RATE_LIMITED';
    case Logout = 'AUTH_LOGOUT';
    case PasswordChanged = 'PASSWORD_CHANGED';
    case PasswordReset = 'PASSWORD_RESET';
    case SessionRevoked = 'SESSION_REVOKED';
    case StepUpSucceeded = 'STEP_UP_SUCCESS';
    case StepUpFailed = 'STEP_UP_FAILED';
    case AccessDenied = 'ACCESS_DENIED';

    public function outcome(): string
    {
        return match ($this) {
            self::LoginFailed, self::LoginRateLimited, self::StepUpFailed, self::AccessDenied => 'failure',
            default => 'success',
        };
    }
}
