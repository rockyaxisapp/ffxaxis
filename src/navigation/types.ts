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
  PostsFeed: undefined;
  AppSettings: undefined;
  CustomHud: undefined;
  JoinUs: undefined;
  Support: undefined;
  AnnouncementDetail: { announcementId: string };
  CreatorProfile: { creatorId: string };
  Conversation: {
    conversationId: string;
    title: string;
    otherUserId?: string;
    otherUserAvatar?: string;
    isGroup?: boolean;
  };
  NewChat: undefined;
  NewGroup: undefined;
  GroupInfo: { conversationId: string };
  UserProfile: { userId: string };
  EditProfile: undefined;
  SearchPlayers: undefined;
  NearbyPlayers: undefined;
  FindTeammates: undefined;
  PublicProfile: { uid: string };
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
