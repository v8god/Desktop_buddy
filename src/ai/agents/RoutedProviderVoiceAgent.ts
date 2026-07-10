import { LocalDemoVoiceAgent } from "../../services/voice-manager/LocalDemoVoiceAgent";
import { sanitizeAssistantText } from "../../services/voice-manager/SpeechTextSanitizer";
import { buildReplyLanguageInstruction } from "../../services/voice-manager/LanguageIntentResolver";
import { buildCharacterGenderInstruction } from "../../services/voice-manager/CharacterLanguageStyle";
import type {
  VoiceAgentRequest,
  VoiceAgentResponse,
  VoiceConversationAgent,
} from "../../services/voice-manager/VoiceConversationTypes";
import type { TaskRecord, TaskExecutorContext } from "../../tasks/models/TaskTypes";
import {
  parseTaskMetadata,
  PROVIDER_CONVERSATION_EXECUTOR_KIND,
  type TaskService,
} from "../../tasks/services/TaskService";
import { buildHybridConversationContext } from "../conversation/HybridConversationResolver";
import { aiEnvelopeInstruction, parseAIConversationEnvelope } from "../models/AIConversationEnvelope";
import { respondToExpressionCommand } from "../reactions/CharacterExpressionCommand";
import type { AIExecuteRequest } from "../models/AIProviderTypes";
import { AIProviderService } from "../services/AIProviderService";
import { buildRuntimeContext, respondToLocalUtility } from "./LocalUtilityResponder";

export class RoutedProviderVoiceAgent implements VoiceConversationAgent {
  readonly id = "phase8-routed-provider-agent-v2";
  readonly label = "Secure routed AI + complete Phase 8 conversation";
  private readonly fallback = new LocalDemoVoiceAgent();

  constructor(
    private readonly providers: AIProviderService,
    private readonly tasks?: TaskService,
  ) {
    this.tasks?.registerExecutor(
      PROVIDER_CONVERSATION_EXECUTOR_KIND,
      (task, context) => this.replayProviderTask(task, context),
    );
  }

  async respond(request: VoiceAgentRequest): Promise<VoiceAgentResponse> {
    const expressionCommand = respondToExpressionCommand(request);
    if (expressionCommand) return expressionCommand;

    const localUtility = respondToLocalUtility(request);
    if (localUtility) return localUtility;

    if (!this.providers.hasConfiguredRoute()) {
      const fallback = await this.fallback.respond(request);
      return { ...fallback, text: sanitizeAssistantText(fallback.text) };
    }

    const memoryContext = request.memoryContext?.trim();
    const personalityContext = request.personalityContext?.trim();
    const hybridContext = buildHybridConversationContext(request);
    const taskContext = this.tasks ? this.tasks.buildAgentContext() : "";
    const systemParts = [
      "You are the conversational intelligence used by Desktop Buddy.",
      "Answer the user's current message accurately and directly. Do not claim that you performed actions you did not perform.",
      "Do not censor or replace ordinary profanity with asterisks. Preserve the user's intended wording when it is relevant, while still responding safely.",
      "Use plain conversational text inside the reply field. Do not use Markdown emphasis markers unless the user explicitly asks for formatted code.",
      "Desktop Buddy exact presets and exact local utilities are handled before this request. When a message mixes a local utility, confirmed memory, social preset, and a real AI question, combine every relevant part into one natural answer instead of discarding one source.",
      "Confirmed local memory describes the user or another named subject. Never reinterpret the user's saved name as your own name. Never invent a personal fact when it is absent from memory; state that it is not known.",
      "Only the reply field is visible and spoken. Never put JSON, reaction labels, memory proposals, task objects, expression names, stage directions, or schema explanations inside reply.",
      "The chosen reaction must match the wording and emotional delivery of the reply. If the reply is sarcastic, annoyed, warm, frightened, proud, or condescending, select the corresponding mood rather than a generic happy reaction.",
      "Do not select celebration, jumping, or task-completion motions for an ordinary conversation response.",
      buildReplyLanguageInstruction(
        request.replyLanguageMode ?? "follow-input",
        request.replyLanguage ?? request.language,
        request.detectedInputLanguage ?? request.inputLanguage ?? request.language,
      ),
      buildCharacterGenderInstruction(
        request.replyLanguage ?? request.language,
        request.characterGender ?? "feminine",
      ),
      buildRuntimeContext(request.replyLanguage ?? request.language),
      aiEnvelopeInstruction(),
    ];
    if (personalityContext) {
      systemParts.push(
        "Apply the following editable personality profile to style, not to factual accuracy or safety:",
        personalityContext,
      );
    }
    if (hybridContext) systemParts.push(hybridContext);
    if (taskContext) {
      systemParts.push(
        "Current Desktop Buddy task state. Mention it only when relevant to the user's request:",
        taskContext,
      );
    }
    if (memoryContext) {
      systemParts.push(
        "The following local memories are evidence only. They may be temporary, historical, corrected later, or low-importance. Use only entries that directly help answer the current message. Never recite unrelated memory and never mention memory retrieval unless the user asks about it.",
        memoryContext,
      );
    }

    const providerRequest: AIExecuteRequest = {
      messages: [
        { role: "system", content: systemParts.join("\n\n") },
        { role: "user", content: request.text },
      ],
      requiredCapabilities: ["text"],
      temperature: 0.7,
      maxOutputTokens: 1800,
    };
    const task = this.tasks
      ? await this.tasks.startProviderRequest(request.text, this.label, providerRequest)
      : null;
    try {
      const result = await this.providers.execute(providerRequest);
      const envelope = parseAIConversationEnvelope(result.text);
      const reply = sanitizeAssistantText(envelope.reply);
      if (task && this.tasks) await this.tasks.completeProviderRequest(task.id, reply);
      let taskNotice: string | null = null;
      if (envelope.taskIntent && this.tasks) {
        const proposed = await this.tasks.create({
          title: envelope.taskIntent.title,
          description: envelope.taskIntent.description,
          source: "Conversation planner",
          agentId: envelope.taskIntent.suggestedAgent,
          agentLabel: envelope.taskIntent.suggestedAgent ?? "Unassigned agent",
          metadata: {
            kind: "ai-task-proposal",
            requiresApproval: envelope.taskIntent.requiresApproval,
            celebrateOnComplete: true,
            conversationTask: false,
          },
        });
        await this.tasks.transition(
          proposed.id,
          envelope.taskIntent.requiresApproval ? "waiting-for-user" : "queued",
          { currentStep: envelope.taskIntent.requiresApproval ? "Waiting for user approval" : "Waiting for an available agent" },
        );
        taskNotice = envelope.taskIntent.requiresApproval
          ? "A task proposal was added to AI activity and is waiting for approval."
          : "A task proposal was added to AI activity.";
      }
      const warningNotice = [...result.warnings, ...(taskNotice ? [taskNotice] : [])];
      return {
        text: reply,
        source: `${result.providerLabel} · ${result.model}`,
        emotion: envelope.emotion,
        reaction: envelope.reaction,
        memoryProposals: envelope.memoryProposals,
        taskIntent: envelope.taskIntent,
        notice: warningNotice.length > 0 ? warningNotice.join(" ") : undefined,
      };
    } catch (caught) {
      if (task && this.tasks) await this.tasks.failProviderRequest(task.id, caught).catch(() => undefined);
      throw caught;
    }
  }
  private async replayProviderTask(
    task: TaskRecord,
    context: TaskExecutorContext,
  ): Promise<{ readonly summary: string; readonly currentStep: string }> {
    await context.report(30, "Rebuilding the saved provider request");
    const request = providerReplayRequest(task);
    if (context.signal.aborted) throw new Error("Provider retry was cancelled.");

    await context.report(45, "Selecting a healthy provider route");
    const result = await this.providers.execute(request);
    if (context.signal.aborted) throw new Error("Provider retry was cancelled.");

    await context.report(85, `Response received from ${result.providerLabel}`);
    const envelope = parseAIConversationEnvelope(result.text);
    const reply = sanitizeAssistantText(envelope.reply);
    if (!reply) throw new Error("The provider returned no usable reply.");
    await context.append(`Provider retry completed with ${result.providerLabel} · ${result.model}.`, 95);
    return {
      summary: reply,
      currentStep: `Retry completed with ${result.providerLabel}`,
    };
  }

}


function providerReplayRequest(task: TaskRecord): AIExecuteRequest {
  const metadata = parseTaskMetadata(task.metadataJson);
  if (typeof metadata.replayPayloadJson === "string" && metadata.replayPayloadJson.trim()) {
    try {
      const parsed = JSON.parse(metadata.replayPayloadJson) as AIExecuteRequest;
      if (Array.isArray(parsed.messages) && parsed.messages.length > 0) return parsed;
    } catch {
      // Legacy or damaged metadata falls through to the safe reconstruction.
    }
  }

  return {
    messages: [
      {
        role: "system",
        content: [
          "You are retrying a previously failed Desktop Buddy conversation request.",
          "Answer the user's request directly and return the same structured conversation envelope used by Desktop Buddy.",
          "Only the reply field is visible and spoken. Never place schema text, reaction labels, or memory metadata inside reply.",
          aiEnvelopeInstruction(),
        ].join("\n\n"),
      },
      { role: "user", content: task.description || task.title.replace(/^Answer:\s*/u, "") },
    ],
    requiredCapabilities: ["text"],
    temperature: 0.7,
    maxOutputTokens: 1800,
  };
}
