import { useParams } from 'react-router';
import MemberAddDialog from './MemberAddDialog';
import ProjectDetailView from './ProjectDetailView';
import ProjectImageAllowanceSection from './ProjectImageAllowanceSection';
import ProjectImageLibrariesSection from './ProjectImageLibrariesSection';
import ProjectKnowledgeBasesSection from './ProjectKnowledgeBasesSection';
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
          knowledgeBases && <ProjectKnowledgeBasesSection {...knowledgeBases} />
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
          imageLibraries && <ProjectImageLibrariesSection {...imageLibraries} />
        }
      />
      {memberDialog && <MemberAddDialog {...memberDialog} />}
    </>
  );
}

// プロジェクトの詳細・変更・利用できる LLM・ナレッジ・画像生成モデル・LoRA・画像ライブラリ・メンバー
// （/admin/projects/:projectId）。
// ほかのプロジェクトの詳細へ移ったときに入力が残らないように、プロジェクトごとに作り直す
export default function ProjectDetailPage() {
  const { projectId } = useParams();
  return <ProjectDetailContent key={projectId} />;
}
