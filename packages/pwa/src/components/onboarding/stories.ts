import { useLingui } from "@lingui/react/macro";

export function useStories(treat: boolean) {
  const { t } = useLingui();

  const stories = [
    {
      scene: "trip" as const,
      action: t`Split four ways`,
      name: t`A trip`,
      steps: [
        {
          title: t`Four friends, one lodge`,
          body: t`You pay for lodging and share a trizum link with Lily, Max and Jo.`,
          amount: t`Lodging · €80`,
        },
        {
          title: t`Lily gets the passes`,
          body: t`Lily joins from her phone and adds the passes for all four of you.`,
          amount: t`Passes · €40`,
        },
        {
          title: t`Max buys lunch`,
          body: t`Max adds lunch for all four. Jo hasn’t paid for anything yet.`,
          amount: t`Lunch · €40`,
        },
        {
          title: t`Two are already even`,
          body: t`You paid €80. Lily and Max paid €40 each. That covers their shares in full.`,
          amount: t`€40 each`,
        },
        {
          title: t`Jo owes you €40`,
          body: t`Once Jo pays you, the whole group is settled.`,
          balances: [t`Jo owes you`, t`€40`, t`Lily and Max`, t`All square`],
        },
      ],
    },
    {
      scene: "group" as const,
      action: t`Include the eight`,
      name: t`Big groups`,
      steps: [
        {
          title: t`A weekend for 24`,
          body: t`Maya pays for the lodge and adds it to your group. All 24 of you share the cost.`,
          amount: t`Maya paid €480`,
        },
        {
          title: t`Same price for now`,
          body: t`You and Leo each owe Maya €20 for the lodge. Then Leo spots the kayaks.`,
          amount: t`Lodge · €20 each`,
        },
        {
          title: t`Eight go kayaking`,
          body: t`Maya pays for Leo and seven others to paddle. You stay ashore with Maya.`,
          amount: t`Kayaks · €80`,
        },
        {
          title: t`Only paddlers pay`,
          body: t`Maya selects just the eight paddlers for the rental. Your share doesn’t change.`,
          amount: t`€10 per paddler`,
        },
        {
          title: t`You owe Maya €20`,
          body: t`Leo owes her €30 for the lodge and the kayak. You only pay for the lodge.`,
          balances: [t`You owe Maya`, t`€20`, t`Leo owes Maya`, t`€30`],
        },
      ],
    },
    {
      scene: "home" as const,
      action: t`Include all three`,
      name: t`Housemates`,
      steps: [
        {
          title: t`Another grocery run`,
          body: t`You paid for groceries for three flatmates, including yourself.`,
          amount: t`You paid €48`,
        },
        {
          title: t`That awkward text`,
          body: t`You start asking Jess and Sam for money. Then you delete the draft.`,
          amount: t`Still unsent`,
        },
        {
          title: t`Share the expense`,
          body: t`You add the groceries to your shared group. Select yourself, Jess and Sam.`,
          amount: t`Groceries · €48`,
        },
        {
          title: t`Everyone sees it`,
          body: t`You’ve already covered your €16. Jess and Sam can see what they each owe you.`,
          amount: t`€16 each`,
        },
        {
          title: t`You’re owed €32`,
          body: t`You can all check the same balance. Nobody needs to scroll back through the chat.`,
          balances: [t`Jess owes you`, t`€16`, t`Sam owes you`, t`€16`],
        },
      ],
    },
    {
      scene: "couple" as const,
      action: t`Split the lamp`,
      name: t`My partner`,
      steps: [
        {
          title: t`Moving day`,
          body: t`You pay for the van. You’re bringing more furniture, so you agree to pay more.`,
          amount: t`Van · €90`,
        },
        {
          title: t`You choose the split`,
          body: t`You take €60 of the rental and assign the rest to Eli.`,
          amount: t`Eli owes you €30`,
        },
        {
          title: t`Eli finds a lamp`,
          body: t`Eli pays for a lamp for the living room. This one you’ll share equally.`,
          amount: t`Lamp · €30`,
        },
        {
          title: t`Your share counts too`,
          body: t`You owe Eli half the lamp. Trizum takes that off what Eli owes you for the van.`,
          amount: t`Your share · €15`,
        },
        {
          title: t`Eli owes you €15`,
          body: t`Eli can pay the difference. You don’t need to send money back and forth.`,
          balances: [t`Eli owed for van`, t`€30`, t`Eli owes you now`, t`€15`],
        },
      ],
    },
    {
      scene: "dinner" as const,
      action: t`Split with Ava`,
      name: t`Eating out`,
      steps: [
        {
          title: t`Dinner for five`,
          body: t`You pay for all five of you and add the bill to your group.`,
          amount: t`You paid €100`,
        },
        {
          title: t`Three head home`,
          body: t`All four friends owe you €20 each. Ava stays with you for dessert.`,
          amount: t`€20 each`,
        },
        {
          title: t`Ava spots the cake`,
          body: t`You pay for a slice to share. How do you want to split it?`,
          amount: t`Cake · €12`,
        },
        {
          title: t`Just you and Ava`,
          body: t`You select only the two of you for dessert. The others still owe €20 each.`,
          amount: t`Dessert · €6 each`,
        },
        {
          title: t`Ava owes you €26`,
          body: t`You get €86 back in all. Your own €26 covers dinner and cake.`,
          balances: [t`Ava owes you`, t`€26`, t`Other 3 owe you`, t`€20 each`],
        },
      ],
    },
    {
      scene: "event" as const,
      action: t`Check the total`,
      name: t`An event`,
      steps: [
        {
          title: t`The stage is booked`,
          body: t`You pay the deposit for a six-person gig and send the crew a group link.`,
          amount: t`You paid €120`,
        },
        {
          title: t`Zoe joins the group`,
          body: t`Zoe opens your link and adds the lighting rental from her phone.`,
          amount: t`Zoe paid €42`,
        },
        {
          title: t`Kai prints the posters`,
          body: t`Kai adds the posters. Everyone can see all three expenses in the group.`,
          amount: t`Kai paid €18`,
        },
        {
          title: t`Time for soundcheck`,
          body: t`All six share €180. You paid €120, Zoe paid €42 and Kai paid €18.`,
          amount: t`€30 each`,
        },
        {
          title: t`You’re owed €90`,
          body: t`Three friends can pay you €30 each. Kai can pay Zoe the remaining €12.`,
          balances: [t`Three pay you`, t`€30 each`, t`Kai pays Zoe`, t`€12`],
        },
      ],
    },
  ];

  if (treat) {
    const dinner = stories.find((story) => story.scene === "dinner");

    if (dinner) {
      dinner.steps[3] = {
        title: t`Cake is on you`,
        body: t`You cover the whole slice. Ava only owes you for dinner.`,
        amount: t`Your dessert · €12`,
      };
      dinner.steps[4] = {
        title: t`Ava owes you €20`,
        body: t`Your four friends only pay for dinner. You get €80 back in all.`,
        balances: [t`Ava owes you`, t`€20`, t`Other 3 owe you`, t`€20 each`],
      };
    }
  }

  return stories;
}
