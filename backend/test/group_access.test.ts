import assert from 'node:assert/strict';
import test from 'node:test';

import {
  DEFAULT_ROLE_PERMISSIONS,
  canSeeGroup,
  canJoinDirectly,
  canViewMessagesAsNonMember,
  effectiveRankAccess,
  needsApproval,
  permissionsForMember,
} from '../src/services/group_access.js';

test('rank access: explicit rank map wins; default fallback when rank not listed', () => {
  const group = { rankAccess: { htn: 'view_only' as const, normal: 'join_auto' as const }, defaultRankAccess: 'hidden' as const };
  assert.equal(effectiveRankAccess(group, 'htn'), 'view_only');
  assert.equal(effectiveRankAccess(group, 'normal'), 'join_auto');
  assert.equal(effectiveRankAccess(group, 'nepal-best'), 'hidden'); // default
});

test('visibility: public is visible to all, restricted by rank, private hidden', () => {
  assert.equal(canSeeGroup({ visibilityMode: 'public' }, null), true);
  assert.equal(canSeeGroup({ visibilityMode: 'private' }, 'normal'), false);
  assert.equal(canSeeGroup({ visibilityMode: 'restricted', rankAccess: { htn: 'view_only' } }, 'htn'), true);
  assert.equal(canSeeGroup({ visibilityMode: 'restricted', rankAccess: { htn: 'view_only' } }, 'normal'), false);
  // hidden for a rank that is explicitly 'hidden'
  assert.equal(canSeeGroup({ visibilityMode: 'public', rankAccess: { normal: 'hidden' } }, 'normal'), false);
  // archived never visible
  assert.equal(canSeeGroup({ visibilityMode: 'public', status: 'archived' }, 'normal'), false);
});

test('join rules: direct join vs approval vs invite-only', () => {
  const g = { visibilityMode: 'approval' as const, rankAccess: { htn: 'view_join_approval' as const, normal: 'join_auto' as const } };
  assert.equal(canJoinDirectly(g, 'normal'), true);
  assert.equal(needsApproval(g, 'htn'), true);
  assert.equal(canJoinDirectly(g, 'htn'), false);
  // invite-only: never direct, never approval (must be invited)
  const invite = { visibilityMode: 'invite_only' as const, rankAccess: { normal: 'full' as const } };
  assert.equal(canJoinDirectly(invite, 'normal'), false);
  assert.equal(needsApproval(invite, 'normal'), false);
});

test('view-only members can read but not send', () => {
  const g = { rankAccess: { normal: 'view_only' as const } };
  assert.equal(canViewMessagesAsNonMember(g, 'normal'), true);
  assert.equal(canJoinDirectly(g, 'normal'), false);
});

test('role permissions: owner has all; per-member override replaces role perms', () => {
  const group = { rolePermissions: { member: ['send_messages' as const] } };
  assert.equal(permissionsForMember(group, 'u1', 'owner').has('manage_settings'), true);
  const memberPerms = permissionsForMember(group, 'u1', 'member');
  assert.equal(memberPerms.has('send_messages'), true);
  assert.equal(memberPerms.has('delete_messages'), false);
  // per-member override replaces
  const overridden = permissionsForMember({ memberPermissionOverrides: { u1: ['pin_messages' as const] } }, 'u1', 'member');
  assert.equal(overridden.has('pin_messages'), true);
  assert.equal(overridden.has('send_messages'), false);
});

test('default role matrix includes manager and expects send_messages for member', () => {
  assert.ok(DEFAULT_ROLE_PERMISSIONS.manager.includes('approve_join_requests'));
  assert.ok(DEFAULT_ROLE_PERMISSIONS.member.includes('send_messages'));
});
