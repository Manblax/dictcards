import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import {
  ApiOperation,
  ApiProperty,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { PasswordResetService } from './password-reset.service';

class ForgotPasswordDto {
  @ApiProperty({ format: 'email' })
  email!: string;
}

class ResetPasswordDto {
  @ApiProperty({ description: 'One-time token from the email link' })
  token!: string;

  @ApiProperty({
    format: 'password',
    minLength: 8,
    description: 'Up to 72 UTF-8 bytes',
  })
  password!: string;
}

@ApiTags('Auth')
@Controller('auth')
export class PasswordResetController {
  constructor(private readonly reset: PasswordResetService) {}

  @Post('forgot-password')
  @HttpCode(202)
  @ApiOperation({ summary: 'Request a password reset email' })
  @ApiResponse({ status: 202, description: 'Request accepted' })
  @ApiResponse({ status: 503, description: 'Email is not configured' })
  request(@Body() body: ForgotPasswordDto) {
    return this.reset.request(body?.email);
  }

  @Post('reset-password')
  @HttpCode(204)
  @ApiOperation({ summary: 'Set a new password with a one-time token' })
  @ApiResponse({
    status: 204,
    description: 'Password changed, sessions revoked',
  })
  @ApiResponse({ status: 410, description: 'Invalid, expired or used token' })
  confirm(@Body() body: ResetPasswordDto) {
    return this.reset.confirm(body?.token, body?.password);
  }
}
