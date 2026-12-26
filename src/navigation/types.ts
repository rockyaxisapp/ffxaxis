import type { NavigatorScreenParams } from '@react-navigation/native';

export type AuthStackParamList = {
  Login: undefined;
  Register: undefined;
  ForgotPassword: undefined;
};

export type MainTabParamList = {
  DeviceSpecs: undefined;
  Store: undefined;
  Community: undefined;
  Chats: undefined;
  Advanced: undefined;
};

export type RootStackParamList = {
  Auth: NavigatorScreenParams<AuthStackParamList>;
  Main: NavigatorScreenParams<MainStackParamList>;
};

export type MainStackParamList = {
  MainTabs: NavigatorScreenParams<MainTabParamList>;
  ProductDetail: { productId: string };
  AnnouncementDetail: { announcementId: string };
  CreatorProfile: { creatorId: string };
  Conversation: { conversationId: string; title: string; otherUserId?: string; isGroup?: boolean };
  NewChat: undefined;
  NewGroup: undefined;
  GroupInfo: { conversationId: string };
  UserProfile: { userId: string };
  Call: {
    callId: string;
    kind: 'voice' | 'video';
    isGroup: boolean;
    conversationId: string;
    role: 'caller' | 'callee';
    room?: string;
    token?: string;
    url?: string;
    peerName?: string;
  };
};
