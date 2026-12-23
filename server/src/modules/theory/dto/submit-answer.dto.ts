import { IsString, IsNotEmpty, IsOptional, IsNumber, Min, MaxLength } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';

const MAX_QUESTION_ID_LENGTH = 64;
const MAX_QUESTION_TEXT_LENGTH = 2000;
const MAX_USER_ANSWER_LENGTH = 8000;

export class SubmitAnswerDto {
  @ApiProperty({
    example: '507f1f77bcf86cd799439022',
    description: 'ID of a question this session served.',
  })
  @IsNotEmpty()
  @IsString()
  @MaxLength(MAX_QUESTION_ID_LENGTH)
  questionId!: string;

  @ApiPropertyOptional({
    description: 'Ignored: the server uses its own copy of the question.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(MAX_QUESTION_TEXT_LENGTH)
  questionText?: string;

  @ApiProperty({
    example: 'useEffect runs after the browser paints...',
    description: "User's text answer",
  })
  @IsNotEmpty()
  @IsString()
  @MaxLength(MAX_USER_ANSWER_LENGTH)
  userAnswer!: string;

  @ApiPropertyOptional({ example: 120, description: 'Time taken in seconds' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  timeTaken?: number;
}
