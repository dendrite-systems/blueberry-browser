import { tool } from 'ai';
import { z } from 'zod';
import type { Window } from '../Window';
import { formatTabData, notFoundError, missingParamError } from './toolHelpers';

/**
 * Tab Group Management Tools
 * 
 * Tools for creating and managing tab groups for visual organization.
 */

export function createGroupTools(window: Window) {
  return {
    /**
     * Create a new tab group
     */
    create_tab_group: tool({
      description: 'Create a new tab group to organize EXISTING tabs together. Requires valid tab IDs - use get_workspace_info or create_tabs first to get tab IDs. Groups provide visual organization and can be collapsed/expanded.',
      inputSchema: z.object({
        name: z.string().describe('Name for the tab group (e.g., "React Research", "Shopping", "Work Docs")'),
        tabIds: z.array(z.string()).describe('Array of EXISTING tab IDs to include in the group. Get these from get_workspace_info or create_tabs result.'),
        color: z.string().optional().describe('Hex color for the group (e.g., "#3b82f6"). Auto-assigned if omitted.'),
      }),
      execute: async ({ name, tabIds, color }) => {
        if (tabIds.length === 0) {
          return {
            error: 'Must provide at least one tab ID',
            message: 'Cannot create empty group',
          };
        }

        // Validate tabs exist
        const validTabIds = tabIds.filter(id => window.getTab(id) !== null);
        if (validTabIds.length === 0) {
          return {
            error: 'No valid tab IDs provided',
            invalidIds: tabIds,
          };
        }

        // Create the group
        const group = window.createTabGroup(name, validTabIds, color);

        const tabs = validTabIds
          .map(id => window.getTab(id))
          .filter(Boolean)
          .map(formatTabData);

        return {
          success: true,
          group: {
            id: group.id,
            name: group.name,
            color: group.color,
            tabCount: group.tabIds.length,
          },
          tabs,
          message: `Created group "${name}" with ${group.tabIds.length} tab(s)`,
        };
      },
    }),

    /**
     * Manage existing tab groups
     */
    manage_tab_groups: tool({
      description: 'Manage tab groups: list all groups, update group properties, add/remove tabs, or delete groups.',
      inputSchema: z.object({
        action: z.enum(['list', 'update', 'add_tabs', 'remove_tabs', 'delete']).describe('Action to perform'),
        groupId: z.string().optional().describe('Group ID (required for update, add_tabs, remove_tabs, delete)'),
        name: z.string().optional().describe('New name for group (for update action)'),
        color: z.string().optional().describe('New color for group (for update action)'),
        collapsed: z.boolean().optional().describe('Collapse state (for update action)'),
        tabIds: z.array(z.string()).optional().describe('Tab IDs to add/remove (for add_tabs, remove_tabs actions)'),
      }),
      execute: async ({ action, groupId, name, color, collapsed, tabIds }) => {
        // Action: List all groups
        if (action === 'list') {
          return listAllGroups(window);
        }

        // All other actions require groupId
        if (!groupId) {
          return missingParamError('groupId', action);
        }

        const group = window.getTabGroup(groupId);
        if (!group) {
          return notFoundError('Group', groupId);
        }

        // Dispatch to action handlers
        switch (action) {
          case 'update':
            return updateGroup(window, groupId, { name, color, collapsed });
          case 'add_tabs':
            return addTabsToGroup(window, groupId, tabIds);
          case 'remove_tabs':
            return removeTabsFromGroup(window, groupId, tabIds);
          case 'delete':
            return deleteGroup(window, groupId, group.name);
          default:
            return { error: 'Invalid action' };
        }
      },
    }),
  };
}

/**
 * Helper: List all tab groups
 */
function listAllGroups(window: Window) {
  const groups = window.getAllTabGroups();
  
  return {
    groupCount: groups.length,
    groups: groups.map(g => ({
      id: g.id,
      name: g.name,
      color: g.color,
      collapsed: g.collapsed,
      tabCount: g.tabIds.length,
      tabs: g.tabIds
        .map(id => window.getTab(id))
        .filter(Boolean)
        .map(formatTabData),
    })),
  };
}

/**
 * Helper: Update group properties
 */
function updateGroup(
  window: Window, 
  groupId: string, 
  updates: { name?: string; color?: string; collapsed?: boolean }
) {
  const changes: any = {};
  if (updates.name !== undefined) changes.name = updates.name;
  if (updates.color !== undefined) changes.color = updates.color;
  if (updates.collapsed !== undefined) changes.collapsed = updates.collapsed;

  const success = window.updateTabGroup(groupId, changes);
  if (!success) {
    return { error: 'Failed to update group' };
  }

  const updatedGroup = window.getTabGroup(groupId);
  return {
    success: true,
    group: {
      id: updatedGroup!.id,
      name: updatedGroup!.name,
      color: updatedGroup!.color,
      collapsed: updatedGroup!.collapsed,
      tabCount: updatedGroup!.tabIds.length,
    },
    message: 'Group updated successfully',
  };
}

/**
 * Helper: Add tabs to a group
 */
function addTabsToGroup(window: Window, groupId: string, tabIds?: string[]) {
  if (!tabIds || tabIds.length === 0) {
    return { error: 'Must provide tabIds to add' };
  }

  const success = window.addTabsToGroup(groupId, tabIds);
  if (!success) {
    return { error: 'Failed to add tabs to group' };
  }

  const updatedGroup = window.getTabGroup(groupId);
  return {
    success: true,
    group: {
      id: updatedGroup!.id,
      name: updatedGroup!.name,
      tabCount: updatedGroup!.tabIds.length,
    },
    message: `Added ${tabIds.length} tab(s) to group`,
  };
}

/**
 * Helper: Remove tabs from a group
 */
function removeTabsFromGroup(window: Window, groupId: string, tabIds?: string[]) {
  if (!tabIds || tabIds.length === 0) {
    return { error: 'Must provide tabIds to remove' };
  }

  const success = window.removeTabsFromGroup(groupId, tabIds);
  if (!success) {
    return { error: 'Failed to remove tabs from group' };
  }

  const updatedGroup = window.getTabGroup(groupId);
  if (!updatedGroup) {
    return {
      success: true,
      message: 'Removed tabs from group. Group was empty and automatically deleted.',
      groupDeleted: true,
    };
  }

  return {
    success: true,
    group: {
      id: updatedGroup.id,
      name: updatedGroup.name,
      tabCount: updatedGroup.tabIds.length,
    },
    message: `Removed ${tabIds.length} tab(s) from group`,
  };
}

/**
 * Helper: Delete a group
 */
function deleteGroup(window: Window, groupId: string, groupName: string) {
  const success = window.deleteTabGroup(groupId);
  if (!success) {
    return { error: 'Failed to delete group' };
  }

  return {
    success: true,
    groupId,
    message: `Deleted group "${groupName}". Tabs remain open but ungrouped.`,
  };
}

