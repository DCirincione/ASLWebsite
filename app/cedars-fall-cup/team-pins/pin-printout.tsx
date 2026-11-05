import type { CedarsCupTeamPin } from "@/lib/cedars-fall-cup-shared";
import { getCedarsCupPinPages } from "@/lib/cedars-cup-pin-printout";
import { SITE_URL } from "@/lib/site-metadata";

export default function PinPrintout({ teams }: { teams: CedarsCupTeamPin[] }) {
  const pages = getCedarsCupPinPages(teams);
  const scoreUrl = `${SITE_URL}/cedars-fall-cup`;
  return (
    <div className="cedars-cup-print">
      {pages.map((page, index) => (
        <section className="cedars-cup-print__page" key={index}>
          <header className="cedars-cup-print__heading">
            <div><p>Aldrich Sports × Tapdin Golf</p><h1>Cedars Fall Cup · Team PINs</h1></div>
            <p>{index + 1} / {pages.length}</p>
          </header>
          <div className="cedars-cup-print__cards">
            {page.map(team => (
              <article className="cedars-cup-print__card" key={team.id}>
                <p className="cedars-cup-print__hole">Starting hole <strong>{team.start_hole ?? "Pending"}</strong></p>
                <h2>{team.name.trim()}</h2>
                <p className="cedars-cup-print__players"><span>{team.player1.trim()}</span><span>{team.player2.trim()}</span></p>
                <div className="cedars-cup-print__code"><span>Team PIN</span><strong>{team.pin}</strong></div>
                <p className="cedars-cup-print__instructions">Choose your team and enter this PIN to submit scores.</p>
                <a className="cedars-cup-print__url" href={scoreUrl}>{scoreUrl.replace(/^https?:\/\/(www\.)?/, "")}</a>
              </article>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
