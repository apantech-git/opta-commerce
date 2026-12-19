import { Global, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import {
  CATEGORY_MODEL,
  CategorySchema,
  IMAGE_MODEL,
  ImageSchema,
  PRODUCT_MODEL,
  ProductSchema,
  STOCK_MOVEMENT_MODEL,
  StockMovementSchema,
  VARIANT_MODEL,
  VariantSchema,
} from '../catalog/catalog.schemas.js';
import { CUSTOMER_SESSION_MODEL, CUSTOMER_TICKET_MODEL, CustomerSessionSchema, CustomerTicketSchema } from '../accounts/account.schemas.js';
import { CHAT_MESSAGE_MODEL, CONVERSATION_MODEL, ChatMessageSchema, ConversationSchema } from '../chat/chat.schemas.js';
import { COUPON_MODEL, CouponSchema } from '../coupons/coupon.schema.js';
import { PARTNER_MODEL, PARTNER_PAYOUT_MODEL, PartnerPayoutSchema, PartnerSchema } from '../coupons/partner.schema.js';
import { CUSTOMER_MODEL, CustomerSchema, ORDER_MODEL, OrderSchema } from '../orders/orders.schemas.js';
import { MEMBERSHIP_MODEL, MembershipSchema } from '../stores/membership.schema.js';
import { STORE_MODEL, StoreSchema } from '../stores/store.schema.js';
import { SOCIAL_ACCOUNT_MODEL, SOCIAL_SNAPSHOT_MODEL, SocialAccountSchema, SocialSnapshotSchema } from '../social/social.schema.js';
import { SUBSCRIPTION_MODEL, SubscriptionSchema } from '../subscriptions/subscription.schema.js';
import { USER_MODEL, UserSchema } from '../users/user.schema.js';

const models = MongooseModule.forFeature([
  { name: USER_MODEL, schema: UserSchema },
  { name: STORE_MODEL, schema: StoreSchema },
  { name: MEMBERSHIP_MODEL, schema: MembershipSchema },
  { name: CATEGORY_MODEL, schema: CategorySchema },
  { name: PRODUCT_MODEL, schema: ProductSchema },
  { name: VARIANT_MODEL, schema: VariantSchema },
  { name: STOCK_MOVEMENT_MODEL, schema: StockMovementSchema },
  { name: IMAGE_MODEL, schema: ImageSchema },
  { name: CUSTOMER_MODEL, schema: CustomerSchema },
  { name: ORDER_MODEL, schema: OrderSchema },
  { name: CUSTOMER_SESSION_MODEL, schema: CustomerSessionSchema },
  { name: CUSTOMER_TICKET_MODEL, schema: CustomerTicketSchema },
  { name: COUPON_MODEL, schema: CouponSchema },
  { name: PARTNER_MODEL, schema: PartnerSchema },
  { name: PARTNER_PAYOUT_MODEL, schema: PartnerPayoutSchema },
  { name: CONVERSATION_MODEL, schema: ConversationSchema },
  { name: CHAT_MESSAGE_MODEL, schema: ChatMessageSchema },
  { name: SUBSCRIPTION_MODEL, schema: SubscriptionSchema },
  { name: SOCIAL_ACCOUNT_MODEL, schema: SocialAccountSchema },
  { name: SOCIAL_SNAPSHOT_MODEL, schema: SocialSnapshotSchema },
]);

/** Todos os modelos do Mongoose, disponíveis para qualquer módulo. */
@Global()
@Module({ imports: [models], exports: [models] })
export class ModelsModule {}
