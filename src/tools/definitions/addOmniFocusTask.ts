import { z } from 'zod';
import { addOmniFocusTask, AddOmniFocusTaskParams } from '../primitives/addOmniFocusTask.js';
import { RequestHandlerExtra } from '@modelcontextprotocol/sdk/shared/protocol.js';
import { ServerRequest, ServerNotification } from '@modelcontextprotocol/sdk/types.js';
import { repetitionRuleSchema } from '../../schemas/repetitionRule.js';
import { logger } from '../../utils/logger.js';
import { formatAddTaskReply } from '../../utils/addReply.js';

const log = logger.child('addOmniFocusTask:handler');

export const schema = z.object({
  name: z.string().describe("The name of the task"),
  note: z.string().optional().describe("Additional notes for the task"),
  dueDate: z.string().optional().describe("The due date of the task in ISO format (YYYY-MM-DD or full ISO date)"),
  deferDate: z.string().optional().describe("The defer date of the task in ISO format (YYYY-MM-DD or full ISO date)"),
  plannedDate: z.string().optional().describe("The planned date (when you intend to work on this) in ISO format (YYYY-MM-DD or full ISO date)"),
  flagged: z.boolean().optional().describe("Whether the task is flagged or not"),
  estimatedMinutes: z.number().optional().describe("Estimated time to complete the task, in minutes"),
  tags: z.array(z.string()).optional().describe("Tags to assign to the task. Names match regardless of case, and a name that matches no tag isn't created: the task is added without it, and the reply says so."),
  projectName: z.string().optional().describe("The name of the project to add the task to (alternative to projectId). With no project or parent task, the task goes to the inbox. A name shared by several projects resolves to the single active or on-hold one outside a dropped folder; otherwise the call fails and the error lists every candidate's ID, to pass as projectId"),
  projectId: z.string().optional().describe("The ID of the project to add the task to (alternative to projectName)"),
  parentTaskId: z.string().optional().describe("The ID of the parent task to create this task as a subtask"),
  parentTaskName: z.string().optional().describe("The name of the parent task to create this task as a subtask (alternative to parentTaskId)"),
  repetitionRule: repetitionRuleSchema.optional().describe("Repetition rule for recurring tasks. Examples: {frequency: 'daily'}, {frequency: 'weekly', daysOfWeek: [1,3,5]}, {frequency: 'monthly', dayOfMonth: 15}")
});

export async function handler(args: z.infer<typeof schema>, _extra: RequestHandlerExtra<ServerRequest, ServerNotification>) {
  try {
    // Call the addOmniFocusTask function 
    const result = await addOmniFocusTask(args as AddOmniFocusTaskParams);
    
    if (result.success) {
      // Task was added successfully. The reply describes what was applied,
      // from the script's result (#164).
      const text = formatAddTaskReply(args, result, () => {
        // This should not happen - log for investigation and inform user
        log.warn('Task created successfully but no ID returned', {
          taskName: args.name,
          projectName: args.projectName,
          projectId: args.projectId
        });
      });

      return {
        content: [{
          type: "text" as const,
          text
        }]
      };
    } else {
      // Task creation failed
      return {
        content: [{
          type: "text" as const,
          text: `Failed to create task: ${result.error}`
        }],
        isError: true
      };
    }
  } catch (err: unknown) {
    const errorMessage = err instanceof Error ? err.message : String(err);
    log.error('Tool execution error', {
      error: errorMessage,
      taskName: args.name,
      projectName: args.projectName,
      projectId: args.projectId
    });
    return {
      content: [{
        type: "text" as const,
        text: `Error creating task: ${errorMessage}`
      }],
      isError: true
    };
  }
} 