import { NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { requireUserRole } from './require-user-role.js';

describe('requireUserRole', () => {
  it('should return the role of the user with the Clerk id', async () => {
    const findUnique = vi.fn().mockResolvedValue({ role: 'PREMIUM' });

    const role = await requireUserRole({ user: { findUnique } } as never, 'clerk-1');

    expect(role).toBe('PREMIUM');
    expect(findUnique).toHaveBeenCalledWith({
      where: { clerkUserId: 'clerk-1' },
      select: { role: true },
    });
  });

  it('should throw NotFoundException when the user does not exist', async () => {
    const findUnique = vi.fn().mockResolvedValue(null);

    await expect(requireUserRole({ user: { findUnique } } as never, 'missing')).rejects.toThrow(
      NotFoundException
    );
  });
});
