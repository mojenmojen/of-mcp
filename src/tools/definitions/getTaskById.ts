import { z } from 'zod';
import { getTaskById, GetTaskByIdParams } from '../primitives/getTaskById.js';
import { RequestHandlerExtra } from '@modelcontextprotocol/sdk/shared/protocol.js';
import { ServerRequest, ServerNotification } from '@modelcontextprotocol/sdk/types.js';
import { logger } from '../../utils/logger.js';
import { formatTaskInfoReply } from '../../utils/taskInfoReply.js';

const log = logger.child('def:getTaskById');

export const schema = z.object({
  taskId: z.string().optional().describe("The ID of the task to retrieve"),
  taskName: z.string().optional().describe("The name of the task to retrieve (alternative to taskId)")
});

export async function handler(args: z.infer<typeof schema>, _extra: RequestHandlerExtra<ServerRequest, ServerNotification>) {
  try {
    // Validate that either taskId or taskName is provided
    if (!args.taskId && !args.taskName) {
      return {
        content: [{
          type: "text" as const,
          text: "Error: Either taskId or taskName must be provided."
        }],
        isError: true
      };
    }

    // Call the getTaskById function 
    const result = await getTaskById(args as GetTaskByIdParams);
    
    if (result.success && result.task) {
      return {
        content: [{
          type: "text" as const,
          text: formatTaskInfoReply(result.task, result.processingErrors)
        }]
      };
    } else {
      // Task retrieval failed
      return {
        content: [{
          type: "text" as const,
          text: `Failed to retrieve task: ${result.error}`
        }],
        isError: true
      };
    }
  } catch (err: unknown) {
    const errorMessage = err instanceof Error ? err.message : String(err);
    log.error('Tool execution error', { error: errorMessage });
    return {
      content: [{
        type: "text" as const,
        text: `Error retrieving task: ${errorMessage}`
      }],
      isError: true
    };
  }
}