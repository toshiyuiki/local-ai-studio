import { useParams } from 'react-router';
import MemberAddDialog from './MemberAddDialog';
import ProjectDetailView from './ProjectDetailView';
import ProjectAssignmentSection from './ProjectAssignmentSection';
import ProjectImageAllowanceSection from './ProjectImageAllowanceSection';
import ProjectLlmModelsSection from './ProjectLlmModelsSection';
import { useProjectDetailPresenter } from './useProjectDetailPresenter';

function ProjectDetailContent() {
  const { viewProps, memberDialog, llmModels, knowledgeBases, imageAllowances, imageLibraries } =
    useProjectDetailPresenter();
  return (
    <>
      <ProjectDetailView
        {...viewProps}
        llmModelsSection={llmModels && <ProjectLlmModelsSection {...llmModels} />}
        knowledgeBasesSection={
          knowledgeBases && <ProjectAssignmentSection kind="knowledgeBases" {...knowledgeBases} />
        }
        imageModelsSection={
          imageAllowances && (
            <ProjectImageAllowanceSection kind="imageModels" {...imageAllowances} />
          )
        }
        lorasSection={
          imageAllowances && <ProjectImageAllowanceSection kind="loras" {...imageAllowances} />
        }
        imageLibrariesSection={
          imageLibraries && <ProjectAssignmentSection kind="imageLibraries" {...imageLibraries} />
        }
      />
      {memberDialog && <MemberAddDialog {...memberDialog} />}
    </>
  );
}

// プロジェクトの詳細・変更・メンバー・利用できる LLM・ナレッジ・画像生成モデル・LoRA・画像ライブラリ・アーカイブ
// （/admin/projects/:projectId）。
// ほかのプロジェクトの詳細へ移ったときに入力が残らないように、プロジェクトごとに作り直す
export default function ProjectDetailPage() {
  const { projectId } = useParams();
  return <ProjectDetailContent key={projectId} />;
}
