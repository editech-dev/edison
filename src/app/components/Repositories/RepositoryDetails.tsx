import { notFound } from 'next/navigation';
import { getRepositoryByName } from '@/app/utils/github';
import { getRepoViews } from '@/app/utils/repo-views';
import RepositoryDetailsClient from './RepositoryDetailsClient';

interface RepositoryDetailsProps {
    repoName: string;
}

export default async function RepositoryDetails({ repoName }: RepositoryDetailsProps) {
    const [repoDetails, initialViews] = await Promise.all([
        getRepositoryByName(repoName),
        getRepoViews(repoName)
    ]);

    if (!repoDetails) {
        notFound();
    }

    return (
        <RepositoryDetailsClient repoDetails={repoDetails} initialViews={initialViews} />
    );
}