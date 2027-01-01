import type { NavigatorScreenParams } from '@react-navigation/native';

import type { FeedScope } from '../types/feed';
import type { CreateTeamDraft } from '../screens/CreateTeamScreen';

export interface GooglePrefillParam {
  uid: string;
  displayName: string;
  email: string;
  photoUrl: string;
}

export type AuthStackParamList = {
  Login: undefined;
  Register: { googlePrefill?: GooglePrefillParam } | undefined;
  ForgotPassword: undefined;
};

export type MainTabParamList = {
  DeviceSpecs: undefined;
  Store: undefined;
  Community: undefined;
  Chats: undefined;
  GamingPosts: undefined;
  Advanced: undefined;
};

export type RootStackParamList = {
  Auth: NavigatorScreenParams<AuthStackParamList>;
  Main: NavigatorScreenParams<MainStackParamList>;
};

export type MainStackParamList = {
  MainTabs: NavigatorScreenParams<MainTabParamList>;
  ProductDetail: { productId: string };
  PostsFeed: { initialScope?: FeedScope } | undefined;
  AppSettings: undefined;
  NotificationPreferences: undefined;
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
  GroupDiscovery: undefined;
  ShareMatch: { matchId: string; title?: string };
  UserProfile: { userId: string };
  EditProfile: undefined;
  SearchPlayers: undefined;
  NearbyPlayers: undefined;
  FindTeammates: undefined;
  EsportsTeams: undefined;
  CreateTeam: undefined;
  TeamPreview: { draft: CreateTeamDraft };
  MyTeam: undefined;
  EditTeam: { name: string; bio: string };
  InvitePlayer: { tab?: 'invite' | 'sent' } | undefined;
  TeamInvitations: undefined;
  TeamIdDisplay: undefined;
  TeamHistory: undefined;
  Legal: { variant: 'privacy' | 'terms' };
  EsportsMatches: undefined;
  CompetitiveMatches: undefined;
  CreatorMatches: undefined;
  CreatorMatchCreate: undefined;
  CreatorMatchManage: { matchId: string; title?: string; status?: string };
  MyMatches: undefined;
  MatchDetail: { matchId: string };
  MatchResult: { matchId: string };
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
    peerAvatar?: string;
    /** Set when the user tapped the "Accept" action on the incoming-call notification. */
    autoAccept?: boolean;
  };
};
