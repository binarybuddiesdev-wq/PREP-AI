import { BadRequestException } from '@nestjs/common';
import { THEORY_QUESTION_NOT_IN_SESSION } from '@/common/constants/api.constants.js';
import type { TheorySession } from '@/generated/postgresql-client/index.js';
import type { PrismaService } from '@/prisma/prisma.service.js';

/** The text of a question this session was given; the client's copy is never trusted. */
export async function findAssignedQuestionText(
  prisma: Pick<PrismaService, 'question'>,
  session: Pick<TheorySession, 'mode' | 'questionIds' | 'pdfQuestions'>,
  questionId: string
): Promise<string> {
  const text =
    session.mode === 'pdf'
      ? findPdfQuestionText(session.pdfQuestions, questionId)
      : await findBankQuestionText(prisma, session.questionIds, questionId);
  if (!text) throw new BadRequestException(THEORY_QUESTION_NOT_IN_SESSION);
  return text;
}

function findPdfQuestionText(pdfQuestions: unknown, questionId: string): string | undefined {
  if (!Array.isArray(pdfQuestions)) return undefined;
  const match = (pdfQuestions as Array<{ id?: unknown; question?: unknown }>).find(
    ({ id }) => id === questionId
  );
  return typeof match?.question === 'string' ? match.question : undefined;
}

async function findBankQuestionText(
  prisma: Pick<PrismaService, 'question'>,
  assignedIds: string[] | undefined,
  questionId: string
): Promise<string | undefined> {
  if (!assignedIds?.includes(questionId)) return undefined;
  const question = await prisma.question.findUnique({
    where: { id: questionId },
    select: { question: true },
  });
  return question?.question;
}
