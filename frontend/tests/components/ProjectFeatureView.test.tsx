import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import ProjectFeatureView from '../../src/components/ProjectFeatureView';

describe('ProjectFeatureView', () => {
  it('見出しと本文を表示する', () => {
    render(
      <ProjectFeatureView title="チャット" message="この機能はこのプロジェクトでは使えません" />,
    );

    expect(screen.getByRole('heading', { level: 1, name: 'チャット' })).toBeInTheDocument();
    expect(screen.getByText('この機能はこのプロジェクトでは使えません')).toBeInTheDocument();
  });
});
