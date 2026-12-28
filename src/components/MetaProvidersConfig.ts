import type { MetaProviderId, MetaConnectionStatus } from '../utils/metaIntegration';

interface MetaProviderConfig {
  id: MetaProviderId;
  name: string;
  badge: string;
  descriptionAr: string;
  descriptionEn: string;
  actionLabelAr: string;
  actionLabelEn: string;
  actionType: 'open_whatsapp' | 'oauth_popup' | 'meta_signup';
  color: string;
  bgGradient: string;
  borderColor: string;
}

export const META_PROVIDERS_CONFIG: MetaProviderConfig[] = [
  {
    id: 'whatsapp_personal',
    name: 'واتساب العادي',
    badge: 'WhatsApp',
    descriptionAr: 'افتح واتساب وقَم بتسجيل الدخول لربط حسابك بسهولة.',
    descriptionEn: 'Open WhatsApp and sign in to link your account.',
    actionLabelAr: 'فتح واتساب',
    actionLabelEn: 'Open WhatsApp',
    actionType: 'open_whatsapp',
    color: '#25D366',
    bgGradient: 'from-[#14261B] via-[#0F1D15] to-[#0A140F]',
    borderColor: '#25D366',
  },
  {
    id: 'whatsapp_business',
    name: 'واتساب للأعمال',
    badge: 'WhatsApp Business',
    descriptionAr: 'قُم بالربط مع واتساب للأعمال لإدارة الردود بشكل احترافي.',
    descriptionEn: 'Connect with WhatsApp Business for automated professional replies.',
    actionLabelAr: 'ربط الحساب',
    actionLabelEn: 'Link Account',
    actionType: 'meta_signup',
    color: '#25D366',
    bgGradient: 'from-[#14261B] via-[#0F1D15] to-[#0A140F]',
    borderColor: '#25D366',
  },
  {
    id: 'messenger',
    name: 'ماسنجر',
    badge: 'Facebook Messenger',
    descriptionAr: 'اربط صفحتك على فيسبوك واستخدم ماسنجر لإدارة الردود بالذكاء الاصطناعي.',
    descriptionEn: 'Link your Facebook page and manage Messenger replies with AI.',
    actionLabelAr: 'ربط الصفحة',
    actionLabelEn: 'Link Page',
    actionType: 'oauth_popup',
    color: '#168AFF',
    bgGradient: 'from-[#122033] via-[#0D1826] to-[#09101A]',
    borderColor: '#168AFF',
  },
];
