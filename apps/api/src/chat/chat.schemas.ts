import { type InferSchemaType, Schema, type Types } from 'mongoose';
import { tenantPlugin } from '../common/tenant.plugin.js';

/**
 * Canais de conversa:
 * - `customer`: cliente da loja (logado no site) com a loja.
 * - `support`: a loja (equipe no painel) com a Opta.
 */
export const CHAT_CHANNELS = ['customer', 'support'] as const;
export type ChatChannel = (typeof CHAT_CHANNELS)[number];

/** Quem fala: o cliente, a equipe da loja ou a equipe da Opta. */
export const CHAT_AUTHORS = ['customer', 'store', 'opta'] as const;
export type ChatAuthor = (typeof CHAT_AUTHORS)[number];

export const CHAT_TOPICS = ['duvida', 'sugestao', 'ajuda', 'pedido'] as const;
export type ChatTopic = (typeof CHAT_TOPICS)[number];
export const TOPIC_LABEL: Record<ChatTopic, string> = {
  duvida: 'Dúvida',
  sugestao: 'Sugestão',
  ajuda: 'Pedido de ajuda',
  pedido: 'Sobre um pedido',
};

/**
 * Conversa. `storeUnread` conta as mensagens que a loja ainda não viu;
 * `otherUnread`, as que o outro lado (o cliente ou a Opta) ainda não viu.
 * Zeram quando o lado abre a conversa.
 */
export const ConversationSchema = new Schema(
  {
    storeId: { type: Schema.Types.ObjectId, required: true, index: true },
    channel: { type: String, enum: CHAT_CHANNELS, required: true },
    topic: { type: String, enum: CHAT_TOPICS, required: true },
    subject: { type: String, required: true, maxlength: 120 },
    /** Cliente (canal `customer`): o cadastro e um retrato do nome e do e-mail na abertura. */
    customerId: { type: Schema.Types.ObjectId, default: null },
    customerName: { type: String, default: '' },
    customerEmail: { type: String, default: '' },
    orderNumber: { type: Number, default: null },
    /** Quem abriu (canal `support`: a pessoa da equipe da loja). */
    openedBy: {
      type: new Schema({ userId: Schema.Types.ObjectId, name: String, email: String }, { _id: false }),
      default: undefined,
    },
    status: { type: String, enum: ['open', 'closed'], default: 'open' },
    closedAt: { type: Date, default: null },
    lastMessageAt: { type: Date, required: true },
    lastMessageFrom: { type: String, enum: CHAT_AUTHORS, required: true },
    lastMessagePreview: { type: String, default: '' },
    messagesCount: { type: Number, default: 0 },
    storeUnread: { type: Number, default: 0 },
    otherUnread: { type: Number, default: 0 },
  },
  { timestamps: true, collection: 'conversations' },
);
ConversationSchema.index({ storeId: 1, channel: 1, lastMessageAt: -1 });
ConversationSchema.index({ storeId: 1, customerId: 1, lastMessageAt: -1 });
ConversationSchema.plugin(tenantPlugin);
export type Conversation = InferSchemaType<typeof ConversationSchema> & { _id: Types.ObjectId; createdAt: Date; updatedAt: Date };
export const CONVERSATION_MODEL = 'Conversation';

export const ChatMessageSchema = new Schema(
  {
    storeId: { type: Schema.Types.ObjectId, required: true, index: true },
    conversationId: { type: Schema.Types.ObjectId, required: true },
    from: { type: String, enum: CHAT_AUTHORS, required: true },
    authorId: { type: Schema.Types.ObjectId, default: null },
    authorName: { type: String, required: true },
    text: { type: String, required: true, maxlength: 4000 },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'chat_messages' },
);
ChatMessageSchema.index({ storeId: 1, conversationId: 1, createdAt: 1 });
ChatMessageSchema.plugin(tenantPlugin);
export type ChatMessage = InferSchemaType<typeof ChatMessageSchema> & { _id: Types.ObjectId; createdAt: Date };
export const CHAT_MESSAGE_MODEL = 'ChatMessage';
