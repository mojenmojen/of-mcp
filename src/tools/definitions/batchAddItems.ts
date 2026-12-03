import { z } from 'zod';
import { batchAddItems, BatchAddItemsParams } from '../primitives/batchAddItems.js';
import { RequestHandlerExtra } from '@modelcontextprotocol/sdk/shared/protocol.js';
import { ServerRequest, ServerNotification } from '@modelcontextprotocol/sdk/types.js';
import { logger } from '../../utils/logger.js';
import { formatBatchAddReply } from '../../utils/batchReply.js';

const log = logger.child('batchAddItems:handler');

export const schema = z.object({
  items: z.array(z.object({
    type: z.enum(['task', 'project']).describe("Type of item to add ('task' or 'project')"),
    name: z.string().describe("The name of the item"),
    note: z.string().optional().describe("Additional notes for the item"),
    dueDate: z.string().optional().describe("The due date in ISO format (YYYY-MM-DD or full ISO date)"),
    deferDate: z.string().optional().describe("The defer date in ISO format (YYYY-MM-DD or full ISO date)"),
    plannedDate: z.string().optional().describe("The planned date in ISO format (YYYY-MM-DD or full ISO date)"),
    flagged: z.boolean().optional().describe("Whether the item is flagged or not"),
    estimatedMinutes: z.number().optional().describe("Estimated time to complete the item, in minutes"),
    tags: z.array(z.string()).optional().describe("Tags to assign to the item. Names match regardless of case, and a name that matches no tag isn't created: the item is added without it, and its line in the reply says so."),

    // Intra-batch references for hierarchical creation
    tempId: z.string().optional().describe("Temporary ID for this item within the batch - used to reference this item as a parent for other items"),
    parentTempId: z.string().optional().describe("Reference to another item's tempId to create this as a child/subtask of that item"),

    // Task-specific properties
    projectName: z.string().optional().describe("For tasks: The name of the project to add the task to. A name shared by several projects resolves to the single active or on-hold one outside a dropped folder; otherwise that item fails and the error lists every candidate's ID, to pass as projectId"),
    projectId: z.string().optional().describe("For tasks: The ID of the project to add the task to (alternative to projectName)"),
    parentTaskId: z.string().optional().describe("For tasks: The ID of the parent task to create this task as a subtask"),
    parentTaskName: z.string().optional().describe("For tasks: The name of the parent task to create this task as a subtask"),

    // Project-specific properties
    folderName: z.string().optional().describe("For projects: The name or \"Parent > Child\" path of the folder to add the project to. If it matches more than one folder, that item fails and the error lists each candidate's path and ID; pass folderId to choose one."),
    folderId: z.string().optional().describe("For projects: The ID of the folder to add the project to (alternative to folderName)"),
    sequential: z.boolean().optional().describe("For projects: Whether tasks in the project should be sequential")
  })).describe("Array of items (tasks or projects) to add")
});

export async function handler(args: z.infer<typeof schema>, _extra: RequestHandlerExtra<ServerRequest, ServerNotification>) {
  try {
    // Call the batchAddItems function (now uses true batching - single OmniJS script)
    const result = await batchAddItems(args.items as BatchAddItemsParams[]);

    const reply = formatBatchAddReply(result, (item, index) => {
      // ID should always exist on success - log if missing
      log.warn('Batch item created successfully but no ID returned', {
        itemName: item.name,
        itemType: item.type,
        itemIndex: index
      });
    });

    return {
      content: [{
        type: "text" as const,
        text: reply.text
      }],
      ...(reply.isError ? { isError: true } : {})
    };
  } catch (err: unknown) {
    const errorMessage = err instanceof Error ? err.message : String(err);
    log.error('Tool execution error', {
      error: errorMessage,
      itemCount: args.items.length,
      itemTypes: args.items.map(i => i.type),
      itemNames: args.items.slice(0, 5).map(i => i.name)
    });
    return {
      content: [{
        type: "text" as const,
        text: `Error processing batch operation: ${errorMessage}`
      }],
      isError: true
    };
  }
} 