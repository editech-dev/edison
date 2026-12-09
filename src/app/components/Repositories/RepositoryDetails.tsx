import { notFound } from 'next/navigation';
import { getRepositoryByName } from '@/app/utils/github';
import { getRepoViews } from '@/app/utils/repo-views';
import RepositoryDetailsClient from './RepositoryDetailsClient';

interface RepositoryDetailsProps {
    repoName: string;
}

export default async function RepositoryDetails({ repoName }: RepositoryDetailsProps) {
    const repoDetails = await getRepositoryByName(repoName);
    if (!repoDetails) {
        notFound();
    }
    // The canonical name, not the URL segment: the lookup ignores case, the view keys do not.
    const initialViews = await getRepoViews(repoDetails.name);

    return (
        <RepositoryDetailsClient repoDetails={repoDetails} initialViews={initialViews} />
    );
}