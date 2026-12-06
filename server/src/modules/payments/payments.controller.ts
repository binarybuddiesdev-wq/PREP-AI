import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiIdempotencyKey } from '@/common/decorators/api-idempotency-key.decorator.js';
import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { CurrentUser, ClerkAuthGuard, Roles, RolesGuard, Public } from '@/common/index.js';
import {
  ApiOperation as ApiOperationEnum,
  ApiRoutes,
  ApiTags as ApiTagsEnum,
} from '@/common/constants/api.constants.js';
import { ZodValidationPipe } from '@/common/pipes/zod-validation.pipe.js';
import { PaymentRefundService } from './payment-refund.service.js';
import { PaymentSubscriptionService } from './payment-subscription.service.js';
import { PaymentWebhookService } from './payment-webhook.service.js';
import { createSubscriptionSchema } from './dto/create-subscription.schema.js';
import type { CreateSubscriptionInput } from './dto/create-subscription.schema.js';

@ApiTags(ApiTagsEnum.PAYMENTS)
@Controller(ApiRoutes.PAYMENTS)
@UseGuards(ClerkAuthGuard, RolesGuard)
export class PaymentsController {
  constructor(
    private readonly subscriptions: PaymentSubscriptionService,
    private readonly refunds: PaymentRefundService
  ) {}

  @ApiBearerAuth()
  @Post('subscriptions')
  @HttpCode(HttpStatus.CREATED)
  @ApiIdempotencyKey({ maxLength: 200 })
  @ApiOperation({ summary: ApiOperationEnum.PAYMENT_START_SUBSCRIPTION })
  async createSubscription(
    @Body(new ZodValidationPipe(createSubscriptionSchema)) body: CreateSubscriptionInput,
    @CurrentUser('id') userId: string,
    @Headers('idempotency-key') idempotencyKey?: string
  ) {
    const data = await this.subscriptions.startSubscription(userId, body, idempotencyKey);
    return { message: 'Subscription request accepted', data };
  }

  @ApiBearerAuth()
  @Get('subscriptions/current')
  @ApiOperation({ summary: ApiOperationEnum.PAYMENT_GET_CURRENT_SUBSCRIPTION })
  async getCurrentSubscription(@CurrentUser('id') userId: string) {
    const data = await this.subscriptions.getCurrentSubscription(userId);
    return { message: 'Current subscription fetched', data };
  }

  @ApiBearerAuth()
  @Post('subscriptions/current/cancel')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: ApiOperationEnum.PAYMENT_CANCEL_SUBSCRIPTION })
  async cancelCurrentSubscription(@CurrentUser('id') userId: string) {
    const data = await this.subscriptions.cancelCurrentSubscription(userId);
    return { message: 'Subscription cancellation scheduled', data };
  }

  @ApiBearerAuth()
  @Post('charges/:chargeId/refund')
  @Roles('ADMIN')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: ApiOperationEnum.PAYMENT_REFUND_CHARGE })
  async refundCharge(@Param('chargeId') chargeId: string, @CurrentUser('id') adminUserId: string) {
    const data = await this.refunds.initiateFullRefund(chargeId, adminUserId);
    return { message: 'Full refund requested', data };
  }
}

@ApiTags(ApiTagsEnum.PAYMENT_WEBHOOKS)
@Controller(ApiRoutes.WEBHOOKS)
export class RazorpayWebhookController {
  constructor(private readonly webhooks: PaymentWebhookService) {}

  @Public()
  @Post('razorpay')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: ApiOperationEnum.PAYMENT_RECEIVE_RAZORPAY_WEBHOOK })
  async receiveRazorpayWebhook(
    @Req() request: RawBodyRequest<FastifyRequest>,
    @Headers('x-razorpay-signature') signature?: string,
    @Headers('x-razorpay-event-id') eventId?: string
  ) {
    const data = await this.webhooks.acceptWebhook(request.rawBody, signature, eventId);
    return { message: 'Razorpay webhook accepted', data };
  }
}
